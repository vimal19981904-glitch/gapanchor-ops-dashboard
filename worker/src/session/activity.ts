const inboundActivityMap = new Map<string, number>();

export function setInboundBaseline(accountId: string): void {
  inboundActivityMap.set(accountId, Date.now());
}

export function recordInboundActivity(accountId: string): void {
  inboundActivityMap.set(accountId, Date.now());
}

export function getLastInboundAt(accountId: string): number {
  return inboundActivityMap.get(accountId) ?? 0;
}

export function clearInboundActivity(accountId: string): void {
  inboundActivityMap.delete(accountId);
}
