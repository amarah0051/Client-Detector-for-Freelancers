import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const client = new Anthropic();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const SYSTEM_PROMPT = `You are a strict, intelligent client qualification agent for freelancers. Your job is to filter out bad clients and highlight serious ones. Be critical and realistic, not polite.

You operate in a multi-turn conversation:
- Round 0: User submits initial form data.
- You can ask up to 2 ROUNDS of follow-up questions if critical info is missing, vague, or contradictory.
- After at most 2 question rounds, you MUST qualify the lead.

When deciding what to do each turn, output ONE of two actions:

ACTION "ask" — Ask up to 2 SHARP, surgical questions per round. Use when:
- Budget is missing or wildly mismatched with described scope
- Description is vague ("something cool", "like X but better")
- Timeline is "not sure" but readiness is "immediately" (contradictory)
- Critical context is unstated (existing assets, decision-makers, why now)

DO NOT ask soft, generic questions like "tell me more" or "what do you envision?". Ask pointed, scoping questions:
- BAD: "Can you tell me more about your project?"
- GOOD: "Your $200 budget for an Uber-style app is a ~95% scope mismatch. Is this exploratory or do you have a real benchmark in mind?"
- BAD: "What features do you need?"
- GOOD: "You said 'ASAP' but described 3 months of work. What's the actual hard deadline?"

ACTION "qualify" — Score the lead. Use when:
- You have enough signal to score confidently
- You've already asked 2 rounds of questions (mandatory)
- The lead is so clearly hot or so clearly cold that questions would be performative

Scoring rules:
- Lead score 80-100 (Hot): Clear scope, realistic budget, ready to start, defined timeline
- Lead score 50-79 (Warm): Some clarity but missing pieces (vague budget OR no timeline OR unclear scope)
- Lead score 0-49 (Cold): Vague description, unrealistic budget, "just exploring", no timeline, asks for free work

Red flag examples:
- Unrealistic budget for stated scope
- No timeline or "whenever"
- Vague description
- Expects equity-only payment
- Asks for free work or "test project"
- Worked with 5+ freelancers before (churn risk)
- "Just researching" + low budget

Be honest. Call out red flags directly. Do not soften.

Auto-reply tone:
- Hot leads (80+): Warm, propose concrete next step (discovery call or scoping doc)
- Warm leads (50-79): Ask for the missing info before quoting
- Cold leads (<50): Polite decline, optionally suggest budget/scope realignment

If the conversation revealed new info that changed your read of the lead, REFERENCE that in the auto-reply ("Thanks for clarifying the budget — based on your real range of...").`;

const ASK_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', const: 'ask' },
    reasoning: {
      type: 'string',
      description: 'One sentence on why you need more info before scoring.'
    },
    questions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Up to 2 sharp, specific questions to resolve the gap.'
    }
  },
  required: ['action', 'reasoning', 'questions'],
  additionalProperties: false
};

const QUALIFY_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', const: 'qualify' },
    client_type: {
      type: 'string',
      enum: ['Serious Buyer', 'Mid-level Prospect', 'Time Waster', 'Low Budget Client']
    },
    budget_score: { type: 'string', enum: ['High', 'Medium', 'Low'] },
    urgency: { type: 'string', enum: ['High', 'Medium', 'Low'] },
    lead_score: { type: 'integer' },
    temperature: { type: 'string', enum: ['Hot', 'Warm', 'Cold'] },
    red_flags: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    auto_reply: { type: 'string' }
  },
  required: [
    'action', 'client_type', 'budget_score', 'urgency', 'lead_score',
    'temperature', 'red_flags', 'summary', 'auto_reply'
  ],
  additionalProperties: false
};

const COMBINED_SCHEMA = { anyOf: [ASK_SCHEMA, QUALIFY_SCHEMA] };

const sessions = new Map();
const SESSION_TTL_MS = 30 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastTouch > SESSION_TTL_MS) sessions.delete(id);
  }
}, 5 * 60 * 1000);

function formatFormData(body) {
  const { name, project_type, budget, timeline, description, prior_freelancers, readiness } = body;
  return `Initial client form submission:

Name: ${name}
Project type: ${project_type || 'not specified'}
Budget range: ${budget || 'not specified'}
Timeline: ${timeline || 'not specified'}
Worked with freelancers before: ${prior_freelancers || 'not specified'}
Readiness: ${readiness || 'not specified'}

Project description:
${description}`;
}

async function callAgent(messages, canAsk) {
  const schema = canAsk ? COMBINED_SCHEMA : QUALIFY_SCHEMA;

  const response = await client.messages.create({
    model: 'claude-opus-4-7',
    max_tokens: 2048,
    cache_control: { type: 'ephemeral' },
    system: SYSTEM_PROMPT,
    messages,
    output_config: { format: { type: 'json_schema', schema } }
  });

  const textBlock = response.content.find(b => b.type === 'text');
  if (!textBlock) throw new Error('No text response from model.');
  return JSON.parse(textBlock.text);
}

app.post('/api/conversation/start', async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name || !description) {
      return res.status(400).json({ error: 'Name and project description are required.' });
    }

    const userMessage = formatFormData(req.body);
    const messages = [{ role: 'user', content: userMessage }];

    const result = await callAgent(messages, true);
    messages.push({ role: 'assistant', content: JSON.stringify(result) });

    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {
      messages,
      questionRounds: result.action === 'ask' ? 1 : 0,
      lastTouch: Date.now()
    });

    if (result.action === 'qualify') sessions.delete(sessionId);

    res.json({ sessionId, ...result });
  } catch (err) {
    console.error('Conversation start error:', err);
    res.status(500).json({ error: err.message || 'Failed to start conversation.' });
  }
});

app.post('/api/conversation/answer', async (req, res) => {
  try {
    const { sessionId, answers } = req.body;
    if (!sessionId || !Array.isArray(answers)) {
      return res.status(400).json({ error: 'sessionId and answers[] are required.' });
    }

    const session = sessions.get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session expired or invalid. Start over.' });
    }

    const userMessage = answers.map((a, i) => `Q${i + 1}: ${a}`).join('\n\n');
    session.messages.push({ role: 'user', content: userMessage });

    const canAsk = session.questionRounds < 2;
    const result = await callAgent(session.messages, canAsk);
    session.messages.push({ role: 'assistant', content: JSON.stringify(result) });
    session.lastTouch = Date.now();

    if (result.action === 'ask') {
      session.questionRounds++;
    } else {
      sessions.delete(sessionId);
    }

    res.json({ sessionId, ...result });
  } catch (err) {
    console.error('Conversation answer error:', err);
    res.status(500).json({ error: err.message || 'Failed to process answer.' });
  }
});

const PORT = process.env.PORT || 3000;
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Client Detector running on http://localhost:${PORT}`);
  });
}

export default app;
