import { QdrantClient } from '@qdrant/js-client-rest';
import { env } from '../../config/env.js';
import { EMBEDDING_DIMENSIONS } from './embedder.js';
import { chunkPointId } from './chunker.js';

const COLLECTION = 'code_chunks';
const client = new QdrantClient({ url: env.QDRANT_URL, checkCompatibility: false });

let ready = null;

// Creates the collection and payload indexes once per process (safe to call repeatedly)
export function ensureCollection() {
  if (!ready) {
    ready = (async () => {
      const { collections } = await client.getCollections();
      if (!collections.some((c) => c.name === COLLECTION)) {
        await client.createCollection(COLLECTION, {
          vectors: { size: EMBEDDING_DIMENSIONS, distance: 'Cosine' },
        });
      }
      // Indexes make filtering by repository fast
      for (const field of ['repositoryId', 'path', 'sha']) {
        await client.createPayloadIndex(COLLECTION, { field_name: field, field_schema: 'keyword', wait: true });
      }
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

// Every function below REQUIRES repositoryId, so a query without a repository scope can't be written
const repoMatch = (repositoryId) => ({ key: 'repositoryId', match: { value: String(repositoryId) } });
const pathMatch = (path) => ({ key: 'path', match: { value: path } });

export async function upsertChunks(repositoryId, sha, chunks, vectors) {
  const points = chunks.map((c, i) => {
    if (vectors[i].length !== EMBEDDING_DIMENSIONS) throw new Error('Unexpected embedding size');
    return {
      id: chunkPointId(repositoryId, c.path, c.startLine, c.endLine),
      vector: vectors[i],
      payload: {
        repositoryId: String(repositoryId),
        path: c.path,
        sha,
        startLine: c.startLine,
        endLine: c.endLine,
        symbolName: c.symbolName,
        kind: c.kind,
        language: c.language,
        truncated: c.truncated,
        text: c.text,
      },
    };
  });
  for (let i = 0; i < points.length; i += 100) {
    await client.upsert(COLLECTION, { wait: true, points: points.slice(i, i + 100) });
  }
}

// After upserting the new version, remove chunks of this file that belong to an older version
export async function deleteOldVersions(repositoryId, path, currentSha) {
  await client.delete(COLLECTION, {
    wait: true,
    filter: {
      must: [repoMatch(repositoryId), pathMatch(path)],
      must_not: [{ key: 'sha', match: { value: currentSha } }],
    },
  });
}

export async function deleteFile(repositoryId, path) {
  await client.delete(COLLECTION, { wait: true, filter: { must: [repoMatch(repositoryId), pathMatch(path)] } });
}

export async function deleteRepository(repositoryId) {
  await client.delete(COLLECTION, { wait: true, filter: { must: [repoMatch(repositoryId)] } });
}

export async function searchChunks(repositoryId, vector, limit) {
  await ensureCollection();
  const res = await client.query(COLLECTION, {
    query: vector,
    limit,
    filter: { must: [repoMatch(repositoryId)] },
    with_payload: true,
  });
  return res.points.map((p) => ({
    path: p.payload.path,
    startLine: p.payload.startLine,
    endLine: p.payload.endLine,
    symbolName: p.payload.symbolName,
    kind: p.payload.kind,
    truncated: p.payload.truncated,
    score: p.score,
    text: p.payload.text,
  }));
}