/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [
      'msedge-tts',
      'ws',
      'bufferutil',
      'utf-8-validate',
      '@langchain/langgraph',
      '@langchain/core',
      '@langchain/langgraph-checkpoint',
    ],
  },
};

export default nextConfig;
