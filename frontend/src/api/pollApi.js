import api from './axios';

function getOrCreateVoterId() {
  if (typeof window === 'undefined') return 'anon-web';
  try {
    let vid = localStorage.getItem('gio_poll_voter_id');
    if (!vid) {
      vid = `v-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      localStorage.setItem('gio_poll_voter_id', vid);
    }
    return vid;
  } catch {
    return 'anon-web';
  }
}

export const CURATED_FALLBACK_POLLS = [
  {
    id: 'gio-poll-priorities',
    slug: 'what-matters-most-this-year',
    category: 'PERSONAL',
    question: 'What matters most to you this year?',
    createdBy: 'GioStex Community',
    daysLeft: 3,
    options: [
      { index: 0, label: 'Health & inner peace', votes: 524 },
      { index: 1, label: 'Career & financial growth', votes: 437 },
      { index: 2, label: 'Family & close friendships', votes: 489 },
      { index: 3, label: 'Travel & new experiences', votes: 287 },
      { index: 4, label: 'Learning new skills', votes: 241 },
    ],
  },
  {
    id: 'gio-poll-world',
    slug: 'top-global-attention-issue',
    category: 'WORLD',
    question: 'What global issue deserves the highest world attention right now?',
    createdBy: 'Global Desk',
    daysLeft: 4,
    options: [
      { index: 0, label: 'Cost of living & good jobs', votes: 612 },
      { index: 1, label: 'Peace & international diplomacy', votes: 538 },
      { index: 2, label: 'Clean energy & climate action', votes: 394 },
      { index: 3, label: 'AI & digital education', votes: 346 },
      { index: 4, label: 'Universal healthcare access', votes: 421 },
    ],
  },
  {
    id: 'gio-poll-tech',
    slug: 'most-helpful-communication-feature',
    category: 'TECH',
    question: 'Which feature helps your daily communication the most?',
    createdBy: 'Tech & Product',
    daysLeft: 5,
    options: [
      { index: 0, label: 'Live chat & voice translation', votes: 468 },
      { index: 1, label: 'Clear international voice/video calls', votes: 419 },
      { index: 2, label: 'Real-time global newsroom', votes: 295 },
      { index: 3, label: 'Quick voice notes & video clips', votes: 312 },
      { index: 4, label: 'Morning friend reminders', votes: 214 },
    ],
  },
  {
    id: 'gio-poll-sports',
    slug: 'most-exciting-live-football',
    category: 'SPORTS',
    question: 'What makes live football most exciting for fans right now?',
    createdBy: 'Sports Desk',
    daysLeft: 2,
    options: [
      { index: 0, label: 'Champions League knockout nights', votes: 584 },
      { index: 1, label: 'World Cup & continental qualifiers', votes: 512 },
      { index: 2, label: 'Rising young local & African stars', votes: 429 },
      { index: 3, label: 'Weekend domestic league rivalries', votes: 376 },
      { index: 4, label: 'Underdog cup surprises', votes: 248 },
    ],
  },
  {
    id: 'gio-poll-health',
    slug: 'best-daily-energy-habit',
    category: 'HEALTH',
    question: 'Which daily habit makes the biggest difference to your energy?',
    createdBy: 'Health & Wellness',
    daysLeft: 4,
    options: [
      { index: 0, label: '7–8 hours of quality sleep', votes: 546 },
      { index: 1, label: 'Daily walk or workout', votes: 418 },
      { index: 2, label: 'Healthy meals & hydration', votes: 463 },
      { index: 3, label: 'Unplugging from screens at night', votes: 289 },
      { index: 4, label: 'Catching up with family & friends', votes: 334 },
    ],
  },
  {
    id: 'gio-poll-travel',
    slug: 'next-dream-destination-reconnect',
    category: 'WORLD',
    question: 'Where would you love to travel or visit friends next?',
    createdBy: 'Global Community',
    daysLeft: 6,
    options: [
      { index: 0, label: 'West Africa (Ghana, Nigeria & neighbors)', votes: 472 },
      { index: 1, label: 'Europe (Spain, UK, France, Italy)', votes: 451 },
      { index: 2, label: 'North America (USA & Canada)', votes: 368 },
      { index: 3, label: 'Asia & Middle East', votes: 294 },
      { index: 4, label: 'Latin America & Caribbean', votes: 263 },
    ],
  },
];

export function computePollPercentages(poll) {
  const options = Array.isArray(poll?.options) ? poll.options : [];
  const totalVotes = options.reduce((sum, o) => sum + Math.max(0, Number(o.votes || 0)), 0);
  const enriched = options.map((o, idx) => {
    const votes = Math.max(0, Number(o.votes || 0));
    const percentage = totalVotes > 0 ? Math.round((votes * 100) / totalVotes) : 0;
    return {
      ...o,
      index: typeof o.index === 'number' ? o.index : idx,
      votes,
      percentage,
    };
  });
  return {
    ...poll,
    totalVotes,
    options: enriched,
  };
}

function getLocalPollVotes(userId = 'guest') {
  try {
    const raw = localStorage.getItem(`gio_multi_poll_votes_${userId}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalPollVote(userId = 'guest', pollKey, optionIndex) {
  try {
    const current = getLocalPollVotes(userId);
    current[String(pollKey)] = optionIndex;
    localStorage.setItem(`gio_multi_poll_votes_${userId}`, JSON.stringify(current));
  } catch {}
}

function getLocalCreatedPolls() {
  try {
    const raw = localStorage.getItem('gio_custom_created_polls_v1');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalCreatedPoll(newPoll) {
  try {
    const list = [newPoll, ...getLocalCreatedPolls()].slice(0, 20);
    localStorage.setItem('gio_custom_created_polls_v1', JSON.stringify(list));
  } catch {}
}

export async function fetchAllPolls(userId = 'guest') {
  const voterId = getOrCreateVoterId();
  const localVotes = getLocalPollVotes(userId);
  const localCustom = getLocalCreatedPolls();

  let backendPolls = [];
  try {
    const res = await api.get('/api/polls', {
      params: { category: 'ALL', voterId },
      timeout: 4500,
    });
    if (Array.isArray(res.data)) {
      backendPolls = res.data;
    }
  } catch {
    // fallback gracefully to curated + local custom polls
  }

  // Merge backend polls + curated fallback polls (deduplicated by question) so user always has 6+ rich multi-option polls
  const merged = [];
  const seenQuestions = new Set();

  for (const p of [...localCustom, ...backendPolls, ...CURATED_FALLBACK_POLLS]) {
    if (!p || !p.question) continue;
    const qKey = p.question.trim().toLowerCase();
    if (seenQuestions.has(qKey)) continue;
    seenQuestions.add(qKey);

    const pollKey = String(p.id || p.slug || qKey);
    const savedLocalOpt = localVotes[pollKey];
    let myOptionIndex =
      typeof p.myOptionIndex === 'number'
        ? p.myOptionIndex
        : typeof savedLocalOpt === 'number'
        ? savedLocalOpt
        : null;

    const opts = (p.options || []).map((o, idx) => {
      let baseVotes = Number(o.votes || 0);
      // If locally voted on a fallback poll without backend vote record, reflect +1
      if (typeof p.myOptionIndex !== 'number' && savedLocalOpt === idx) {
        baseVotes += 1;
      }
      return {
        index: typeof o.index === 'number' ? o.index : idx,
        label: o.label || `Option ${idx + 1}`,
        votes: baseVotes,
      };
    });

    merged.push(
      computePollPercentages({
        ...p,
        id: p.id || pollKey,
        myOptionIndex,
        hasVoted: myOptionIndex !== null,
        options: opts,
      })
    );
  }

  return merged;
}

export async function voteOnPoll(poll, optionIndex, userId = 'guest') {
  const voterId = getOrCreateVoterId();
  const pollKey = String(poll.id || poll.slug);
  saveLocalPollVote(userId, pollKey, optionIndex);

  // If numeric backend ID exists, persist to backend too
  if (typeof poll.id === 'number' || /^\d+$/.test(String(poll.id))) {
    try {
      const res = await api.post(`/api/polls/${poll.id}/vote`, {
        optionIndex,
        voterId,
      });
      if (res?.data) {
        return computePollPercentages(res.data);
      }
    } catch {}
  }

  // Optimistic local calculation
  const prevVotedIdx = typeof poll.myOptionIndex === 'number' ? poll.myOptionIndex : null;
  const nextOptions = (poll.options || []).map((opt, idx) => {
    let v = Number(opt.votes || 0);
    if (prevVotedIdx !== null && idx === prevVotedIdx && prevVotedIdx !== optionIndex) {
      v = Math.max(0, v - 1);
    }
    if (idx === optionIndex && prevVotedIdx !== optionIndex) {
      v += 1;
    }
    return { ...opt, votes: v };
  });

  return computePollPercentages({
    ...poll,
    myOptionIndex: optionIndex,
    hasVoted: true,
    options: nextOptions,
  });
}

export async function createNewCommunityPoll({ question, category = 'WORLD', options = [] }) {
  const voterId = getOrCreateVoterId();
  const cleanOptions = options.map((o) => String(o || '').trim()).filter(Boolean);

  try {
    const res = await api.post('/api/polls', {
      question: question.trim(),
      category,
      options: cleanOptions,
      voterId,
    });
    if (res?.data) {
      return computePollPercentages(res.data);
    }
  } catch {}

  const localPoll = computePollPercentages({
    id: `local-poll-${Date.now()}`,
    slug: `local-poll-${Date.now()}`,
    category,
    question: question.trim(),
    createdBy: 'You',
    daysLeft: 5,
    myOptionIndex: null,
    hasVoted: false,
    options: cleanOptions.map((label, index) => ({ index, label, votes: 0 })),
  });
  saveLocalCreatedPoll(localPoll);
  return localPoll;
}
