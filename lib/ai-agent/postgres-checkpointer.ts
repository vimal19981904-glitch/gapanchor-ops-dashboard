import {
  BaseCheckpointSaver,
  type Checkpoint,
  type CheckpointMetadata,
  type CheckpointTuple,
} from '@langchain/langgraph';
import type { RunnableConfig } from '@langchain/core/runnables';
import { prisma } from '@/lib/prisma';

type ChannelVersions = Record<string, number | string>;
type CheckpointListOptions = Parameters<BaseCheckpointSaver['list']>[1];
type CheckpointPendingWrite = NonNullable<CheckpointTuple['pendingWrites']>[number];
type PendingWrite = Parameters<BaseCheckpointSaver['putWrites']>[1][number];

type StoredWriteEntry = {
  taskId: string;
  channel: string;
  valueBase64: string;
  type: string;
  taskPath: string;
};

/**
 * LangGraph BaseCheckpointSaver backed by PostgreSQL (`AiAgentCheckpoint`).
 * Note: Only persists conversation graph checkpoints in dedicated AiAgentCheckpoint table;
 * never modifies CRM business records.
 */
export class PrismaPostgresSaver extends BaseCheckpointSaver {
  private memCache = new Map<string, CheckpointTuple>();

  private memKey(threadId: string, checkpointNs: string, checkpointId?: string | null) {
    return `${threadId}::${checkpointNs}::${checkpointId || 'latest'}`;
  }

  private async encodeTyped(value: unknown): Promise<{ type: string; dataBase64: string }> {
    const [type, bytes] = await this.serde.dumpsTyped(value);
    return {
      type,
      dataBase64: Buffer.from(bytes).toString('base64'),
    };
  }

  private async decodeTyped<T>(type: string, dataBase64: string): Promise<T> {
    const bytes = new Uint8Array(Buffer.from(dataBase64, 'base64'));
    return (await this.serde.loadsTyped(type, bytes)) as T;
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = String(config.configurable?.thread_id || '').trim();
    const checkpointNs = String(config.configurable?.checkpoint_ns || '');
    const checkpointId = config.configurable?.checkpoint_id
      ? String(config.configurable.checkpoint_id)
      : null;

    if (!threadId) return undefined;

    const cached = this.memCache.get(this.memKey(threadId, checkpointNs, checkpointId));
    if (cached) return cached;

    const row = checkpointId
      ? await prisma.aiAgentCheckpoint.findUnique({
          where: {
            threadId_checkpointNs_checkpointId: {
              threadId,
              checkpointNs,
              checkpointId,
            },
          },
        })
      : await prisma.aiAgentCheckpoint.findFirst({
          where: { threadId, checkpointNs },
          orderBy: { createdAt: 'desc' },
        });

    if (!row) return undefined;

    const ckPayload = JSON.parse(row.checkpointJson) as { type: string; dataBase64: string };
    const metaPayload = JSON.parse(row.metadataJson) as { type: string; dataBase64: string };
    const checkpoint = await this.decodeTyped<Checkpoint>(ckPayload.type, ckPayload.dataBase64);
    const metadata = await this.decodeTyped<CheckpointMetadata>(
      metaPayload.type,
      metaPayload.dataBase64,
    );

    const rawWrites = row.writesJson ? (JSON.parse(row.writesJson) as StoredWriteEntry[]) : [];
    const pendingWrites: CheckpointPendingWrite[] = [];
    for (const w of rawWrites) {
      const val = await this.decodeTyped<unknown>(w.type, w.valueBase64);
      pendingWrites.push([w.taskId, w.channel, val]);
    }

    return {
      config: {
        configurable: {
          thread_id: row.threadId,
          checkpoint_ns: row.checkpointNs,
          checkpoint_id: row.checkpointId,
        },
      },
      checkpoint,
      metadata,
      parentConfig: row.parentCheckpointId
        ? {
            configurable: {
              thread_id: row.threadId,
              checkpoint_ns: row.checkpointNs,
              checkpoint_id: row.parentCheckpointId,
            },
          }
        : undefined,
      pendingWrites,
    };
  }

  async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions,
  ): AsyncGenerator<CheckpointTuple> {
    const threadId = String(config.configurable?.thread_id || '').trim();
    const checkpointNs =
      config.configurable?.checkpoint_ns !== undefined
        ? String(config.configurable.checkpoint_ns)
        : undefined;
    if (!threadId) return;

    const rows = await prisma.aiAgentCheckpoint.findMany({
      where: {
        threadId,
        ...(checkpointNs !== undefined ? { checkpointNs } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: options?.limit ?? 20,
    });

    for (const row of rows) {
      const tuple = await this.getTuple({
        configurable: {
          thread_id: row.threadId,
          checkpoint_ns: row.checkpointNs,
          checkpoint_id: row.checkpointId,
        },
      });
      if (tuple) yield tuple;
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions,
  ): Promise<RunnableConfig> {
    const threadId = String(config.configurable?.thread_id || '').trim();
    const checkpointNs = String(config.configurable?.checkpoint_ns || '');
    const parentCheckpointId = config.configurable?.checkpoint_id
      ? String(config.configurable.checkpoint_id)
      : null;

    const stepNum = typeof (metadata as any)?.step === 'number' ? Number((metadata as any).step) : 1;
    const ckEncoded = await this.encodeTyped(checkpoint);
    const metaEncoded = await this.encodeTyped(metadata);

    const savedConfig: RunnableConfig = {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: checkpointNs,
        checkpoint_id: checkpoint.id,
      },
    };
    const tuple: CheckpointTuple = {
      config: savedConfig,
      checkpoint,
      metadata,
      parentConfig: parentCheckpointId
        ? {
            configurable: {
              thread_id: threadId,
              checkpoint_ns: checkpointNs,
              checkpoint_id: parentCheckpointId,
            },
          }
        : undefined,
      pendingWrites: [],
    };
    if (this.memCache.size > 200) {
      this.memCache.clear();
    }
    this.memCache.set(this.memKey(threadId, checkpointNs, checkpoint.id), tuple);
    this.memCache.set(this.memKey(threadId, checkpointNs, null), tuple);

    // Keep intermediate pre-analysis steps (__start__, read_crm_data) in-memory only;
    // persist completed/post-analysis steps (>= 1) cleanly to Supabase Postgres.
    if (stepNum < 1) {
      return savedConfig;
    }

    await prisma.aiAgentCheckpoint.upsert({
      where: {
        threadId_checkpointNs_checkpointId: {
          threadId,
          checkpointNs,
          checkpointId: checkpoint.id,
        },
      },
      update: {
        parentCheckpointId,
        checkpointJson: JSON.stringify(ckEncoded),
        metadataJson: JSON.stringify(metaEncoded),
      },
      create: {
        threadId,
        checkpointNs,
        checkpointId: checkpoint.id,
        parentCheckpointId,
        checkpointJson: JSON.stringify(ckEncoded),
        metadataJson: JSON.stringify(metaEncoded),
      },
    });

    return savedConfig;
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string,
    taskPath = '',
  ): Promise<void> {
    const threadId = String(config.configurable?.thread_id || '').trim();
    const checkpointNs = String(config.configurable?.checkpoint_ns || '');
    const checkpointId = String(config.configurable?.checkpoint_id || '').trim();
    if (!threadId || !checkpointId || writes.length === 0) return;

    const existing = await prisma.aiAgentCheckpoint.findUnique({
      where: {
        threadId_checkpointNs_checkpointId: {
          threadId,
          checkpointNs,
          checkpointId,
        },
      },
      select: { writesJson: true },
    });
    if (!existing) return;

    const current = existing.writesJson ? (JSON.parse(existing.writesJson) as StoredWriteEntry[]) : [];
    const additions: StoredWriteEntry[] = await Promise.all(
      writes.map(async ([channel, value]) => {
        const encoded = await this.encodeTyped(value);
        return {
          taskId,
          channel: String(channel),
          valueBase64: encoded.dataBase64,
          type: encoded.type,
          taskPath,
        };
      }),
    );

    await prisma.aiAgentCheckpoint.update({
      where: {
        threadId_checkpointNs_checkpointId: {
          threadId,
          checkpointNs,
          checkpointId,
        },
      },
      data: {
        writesJson: JSON.stringify([...current, ...additions]),
      },
    });
  }

  async deleteThread(threadId: string): Promise<void> {
    for (const k of Array.from(this.memCache.keys())) {
      if (k.startsWith(`${threadId}::`)) {
        this.memCache.delete(k);
      }
    }
    await prisma.aiAgentCheckpoint.deleteMany({
      where: { threadId },
    });
  }
}
