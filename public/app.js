const form = document.getElementById('qualify-form');
const submitBtn = document.getElementById('submit-btn');
const exampleBtn = document.getElementById('example-btn');
const resetBtn = document.getElementById('reset-btn');
const formSection = document.getElementById('form-section');
const conversationSection = document.getElementById('conversation-section');
const conversationHistory = document.getElementById('conversation-history');
const conversationTitle = document.getElementById('conversation-title');
const loadingSection = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const errorSection = document.getElementById('error');
const errorMessage = document.getElementById('error-message');

const EXAMPLES = [
  {
    name: 'Mark Wilson',
    project_type: 'Web app',
    budget: '$10,000 – $50,000',
    timeline: '1–3 months',
    description: 'We need a B2B SaaS dashboard for our sales team. Should integrate with HubSpot, show pipeline metrics, allow custom reports. We have a designer ready, just need someone who can build it in React + Node. Looking for a 3-month engagement starting next week.',
    prior_freelancers: '3–5 times',
    readiness: 'Ready to start immediately'
  },
  {
    name: 'Random Guy',
    project_type: 'Mobile app',
    budget: 'Under $500',
    timeline: 'Not sure',
    description: 'I want to build something like Uber but cheaper. It needs to handle payments, GPS tracking, ratings, the whole thing. I have an idea I think will be huge. Can you do it?',
    prior_freelancers: 'Never',
    readiness: 'Just exploring options'
  },
  {
    name: 'Sarah Chen',
    project_type: 'Website / landing page',
    budget: '$2,000 – $10,000',
    timeline: 'ASAP (within 1 week)',
    description: 'Marketing landing page for our Series A announcement. We have copy and brand guidelines from our agency. Need it built in Webflow with a hero animation, 3 feature sections, customer logo wall, and a pricing table. We are aiming to launch in 6 weeks.',
    prior_freelancers: '1–2 times',
    readiness: 'Within a few weeks'
  }
];

let currentExampleIndex = 0;
let currentSessionId = null;
let currentQuestions = [];

function setLoading(loading, text = 'Analyzing lead...') {
  submitBtn.disabled = loading;
  loadingText.textContent = text;
  loadingSection.hidden = !loading;
}

function showError(msg) {
  errorMessage.textContent = msg;
  errorSection.hidden = false;
  loadingSection.hidden = true;
}

function hideAlerts() {
  errorSection.hidden = true;
  loadingSection.hidden = true;
}

function renderSubmissionSummary(formData) {
  const turn = document.createElement('div');
  turn.className = 'turn turn-user submission';
  turn.innerHTML = `
    <div class="turn-label">You submitted</div>
    <div class="turn-body">
      <div class="meta-line"><strong>${escapeHtml(formData.name || 'Anonymous')}</strong> · ${escapeHtml(formData.project_type || 'No type')}</div>
      <div class="meta-line">Budget: ${escapeHtml(formData.budget || 'not specified')} · Timeline: ${escapeHtml(formData.timeline || 'not specified')}</div>
      <div class="meta-line">Readiness: ${escapeHtml(formData.readiness || 'not specified')}</div>
      <div class="description">${escapeHtml(formData.description || '')}</div>
    </div>
  `;
  conversationHistory.appendChild(turn);
}

function renderAgentQuestions(result, round) {
  currentQuestions = result.questions;
  const turn = document.createElement('div');
  turn.className = 'turn turn-agent';
  const reasoningHtml = result.reasoning
    ? `<div class="reasoning">💭 ${escapeHtml(result.reasoning)}</div>`
    : '';
  const inputsHtml = result.questions.map((q, i) => `
    <div class="question-block">
      <div class="question-text">${escapeHtml(q)}</div>
      <input type="text" class="answer-input" data-idx="${i}" placeholder="Your answer..." autocomplete="off" />
    </div>
  `).join('');

  turn.innerHTML = `
    <div class="turn-label">🤖 Agent · Round ${round}</div>
    <div class="turn-body">
      ${reasoningHtml}
      <div class="questions">${inputsHtml}</div>
      <button type="button" class="submit-answers" id="submit-answers-btn">Submit answers</button>
    </div>
  `;
  conversationHistory.appendChild(turn);

  const firstInput = turn.querySelector('.answer-input');
  if (firstInput) firstInput.focus();

  document.getElementById('submit-answers-btn').addEventListener('click', submitAnswers);
}

function renderUserAnswers(answers, questions) {
  const turn = document.createElement('div');
  turn.className = 'turn turn-user';
  const itemsHtml = answers.map((a, i) => `
    <div class="answer-block">
      <div class="prior-question">Q: ${escapeHtml(questions[i] || '')}</div>
      <div class="prior-answer">A: ${escapeHtml(a)}</div>
    </div>
  `).join('');
  turn.innerHTML = `
    <div class="turn-label">Your answers</div>
    <div class="turn-body">${itemsHtml}</div>
  `;
  conversationHistory.appendChild(turn);
}

function renderQualification(result) {
  conversationTitle.textContent = 'Qualification complete';
  const tempClass = (result.temperature || 'cold').toLowerCase();
  const flagsHtml = result.red_flags && result.red_flags.length > 0
    ? result.red_flags.map(f => `<li>${escapeHtml(f)}</li>`).join('')
    : `<li class="none">No red flags detected.</li>`;

  const turn = document.createElement('div');
  turn.className = 'turn turn-result';
  turn.innerHTML = `
    <div class="turn-label">🎯 Final verdict</div>
    <div class="result-card">
      <div class="score-block">
        <div class="lead-score ${tempClass}">${result.lead_score}</div>
        <div class="temperature ${tempClass}">${escapeHtml(result.temperature)}</div>
      </div>

      <div class="meta-grid">
        <div class="meta">
          <span class="label">Client type</span>
          <span class="value">${escapeHtml(result.client_type)}</span>
        </div>
        <div class="meta">
          <span class="label">Budget</span>
          <span class="value">${escapeHtml(result.budget_score)}</span>
        </div>
        <div class="meta">
          <span class="label">Urgency</span>
          <span class="value">${escapeHtml(result.urgency)}</span>
        </div>
      </div>

      <div class="section">
        <h3>Summary</h3>
        <p>${escapeHtml(result.summary)}</p>
      </div>

      <div class="section">
        <h3>Red flags</h3>
        <ul class="red-flags">${flagsHtml}</ul>
      </div>

      <div class="section">
        <h3>Suggested reply</h3>
        <div class="reply-box">
          <p>${escapeHtml(result.auto_reply)}</p>
          <button type="button" class="copy-btn">Copy</button>
        </div>
      </div>
    </div>
  `;
  conversationHistory.appendChild(turn);

  const copyBtn = turn.querySelector('.copy-btn');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(result.auto_reply);
      copyBtn.textContent = 'Copied!';
      copyBtn.classList.add('copied');
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
        copyBtn.classList.remove('copied');
      }, 1500);
    } catch (err) {
      alert('Could not copy. Select the text manually.');
    }
  });

  scrollToBottom();
}

function scrollToBottom() {
  conversationSection.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let questionRound = 0;

async function startConversation(formData) {
  hideAlerts();
  formSection.hidden = true;
  conversationSection.hidden = false;
  conversationHistory.innerHTML = '';
  questionRound = 0;
  currentSessionId = null;
  currentQuestions = [];

  conversationTitle.textContent = 'Agent is analyzing...';
  renderSubmissionSummary(formData);
  setLoading(true, 'Analyzing lead...');

  try {
    const res = await fetch('/api/conversation/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    setLoading(false);
    handleAgentResponse(data);
  } catch (err) {
    setLoading(false);
    showError(err.message);
  }
}

async function submitAnswers() {
  const inputs = document.querySelectorAll('.answer-input');
  const answers = Array.from(inputs).map(i => i.value.trim());

  if (answers.some(a => a.length === 0)) {
    alert('Please answer all questions.');
    return;
  }

  document.querySelectorAll('.answer-input').forEach(i => i.disabled = true);
  const submitBtn = document.getElementById('submit-answers-btn');
  if (submitBtn) submitBtn.disabled = true;

  renderUserAnswers(answers, currentQuestions);
  setLoading(true, 'Re-evaluating with new info...');

  try {
    const res = await fetch('/api/conversation/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId, answers })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    setLoading(false);
    handleAgentResponse(data);
  } catch (err) {
    setLoading(false);
    showError(err.message);
  }
}

function handleAgentResponse(data) {
  currentSessionId = data.sessionId;

  if (data.action === 'ask') {
    questionRound++;
    renderAgentQuestions(data, questionRound);
    scrollToBottom();
  } else if (data.action === 'qualify') {
    renderQualification(data);
  } else {
    showError('Unknown response from agent.');
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const formData = Object.fromEntries(new FormData(form).entries());
  startConversation(formData);
});

exampleBtn.addEventListener('click', () => {
  const ex = EXAMPLES[currentExampleIndex % EXAMPLES.length];
  currentExampleIndex++;
  for (const [key, value] of Object.entries(ex)) {
    const field = form.elements[key];
    if (field) field.value = value;
  }
});

resetBtn.addEventListener('click', () => {
  hideAlerts();
  conversationSection.hidden = true;
  formSection.hidden = false;
  conversationHistory.innerHTML = '';
  currentSessionId = null;
  questionRound = 0;
  formSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
