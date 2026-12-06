import { env } from '../../config/env.js';

// Both default and fallback models produce 384-dimensional vectors
export const EMBEDDING_DIMENSIONS = 384;

const isBge = /bge/i.test(env.EMBEDDING_MODEL);
// BGE models are trained to expect this prefix on QUESTIONS only (not on documents)
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

let extractorPromise = null;

// Loaded lazily: the first call downloads the model (~35 MB), later calls reuse it
function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      return pipeline('feature-extraction', env.EMBEDDING_MODEL);
    })();
    extractorPromise.catch(() => {
      extractorPromise = null; // allow a retry if the download failed
    });
  }
  return extractorPromise;
}

async function embed(texts) {
  const extractor = await getExtractor();
  // normalize:true makes cosine similarity behave well; pooling must match the model
  const output = await extractor(texts, { pooling: isBge ? 'cls' : 'mean', normalize: true });
  return output.tolist();
}

export async function embedDocuments(texts, batchSize = 16) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    vectors.push(...(await embed(texts.slice(i, i + batchSize))));
  }
  return vectors;
}

export async function embedQuery(question) {
  const [vector] = await embed([isBge ? QUERY_PREFIX + question : question]);
  return vector;
}