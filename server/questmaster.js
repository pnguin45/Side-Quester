// The Quest Master: asks Claude to invent a custom quest. Only used when ANTHROPIC_API_KEY is set.
import { CATS } from './quests.js';

const COST = ['free', 'under $10', 'under $30', 'any budget'];
const WITH = { s: 'alone', f: 'with friends', b: 'alone or with friends' };
const WHERE = { i: 'indoors', o: 'outdoors', b: 'indoors or outdoors' };

export async function askQuestMaster(situation, f) {
  const prompt = `Invent one fun, real-world "side quest": like a video-game side quest, but done in real life today.
The person's situation: ${JSON.stringify(situation)}
Limits: at most ${f.time} minutes; ${COST[f.cost]}; ${WITH[f.w]}; ${WHERE[f.lo]}; energy ${['', 'low', 'medium', 'high'][f.en]}.
Rules: legal, safe, kind and respectful of other people and property. No trespassing, dangerous stunts, alcohol or drugs, and nothing that asks strangers for personal information. Make it specific and a little surprising.
Reply with only a JSON object: {"t": title (max 50 chars), "d": one or two sentences, "steps": [2 to 4 short steps], "m": minutes, "co": 0|1|2|3 (free, under $10, under $30, more), "c": one of ${JSON.stringify(CATS)}, "r": "c"|"r"|"e"|"l" (common, rare, epic, legendary; legendary only for something truly memorable)}`;
  const res = await fetch((process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.QUEST_MASTER_MODEL || 'claude-haiku-5-5', max_tokens: 600, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error('Quest Master request failed: ' + res.status);
  const data = await res.json();
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Quest Master gave no quest');
  return JSON.parse(m[0]);
}
