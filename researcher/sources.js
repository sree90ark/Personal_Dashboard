'use strict';

/**
 * researcher/sources.js
 * Static source lists / config used by researcher/index.js.
 * Kept separate so URLs and curated content can be tweaked without
 * touching the fetch/aggregation logic.
 */

const HN_QUERIES = [
  {
    label: 'AI',
    url: 'https://hn.algolia.com/api/v1/search_by_date?query=%22AI%22&tags=story&numericFilters=points%3E30&hitsPerPage=15'
  },
  {
    label: 'LLM',
    url: 'https://hn.algolia.com/api/v1/search_by_date?query=%22LLM%22&tags=story&numericFilters=points%3E30&hitsPerPage=15'
  }
];

const AI_RSS_FEEDS = [
  {
    name: 'Google News (AI)',
    url: 'https://news.google.com/rss/search?q=artificial+intelligence&hl=en-US&gl=US&ceid=US:en',
    take: 8
  },
  {
    name: 'MIT Technology Review',
    url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed',
    take: 8
  },
  {
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    take: 8
  }
];

const AI_RESOURCES = [
  {
    title: 'Anthropic Documentation',
    url: 'https://docs.anthropic.com/',
    description: 'Official docs for the Claude API, prompting guides, and tool use.'
  },
  {
    title: 'OpenAI Cookbook',
    url: 'https://cookbook.openai.com/',
    description: 'Practical examples and guides for building with OpenAI models.'
  },
  {
    title: 'Hugging Face',
    url: 'https://huggingface.co/',
    description: 'Open-source models, datasets, and tools for machine learning.'
  },
  {
    title: 'arXiv cs.AI',
    url: 'https://arxiv.org/list/cs.AI/recent',
    description: 'Latest preprints in artificial intelligence research.'
  },
  {
    title: 'Papers with Code',
    url: 'https://paperswithcode.com/',
    description: 'Machine learning papers paired with their code implementations and benchmarks.'
  },
  {
    title: 'DeepLearning.AI',
    url: 'https://www.deeplearning.ai/',
    description: "Andrew Ng's courses and newsletter on practical deep learning."
  },
  {
    title: '3Blue1Brown: Neural Networks',
    url: 'https://www.3blue1brown.com/topics/neural-networks',
    description: 'Beautifully animated visual explanations of how neural networks work.'
  },
  {
    title: 'r/MachineLearning',
    url: 'https://www.reddit.com/r/MachineLearning/',
    description: 'Community discussion of ML research, news, and projects.'
  }
];

const STOCK_RSS_FEEDS = [
  {
    name: 'Yahoo Finance',
    url: 'https://finance.yahoo.com/news/rssindex',
    take: 10
  },
  {
    name: 'CNBC Markets',
    url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    take: 10
  },
  {
    name: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    take: 10
  }
];

const ZENQUOTES_URL = 'https://zenquotes.io/api/quotes';

const MOTIVATION_RESOURCES = [
  {
    title: 'Atomic Habits (James Clear)',
    url: 'https://jamesclear.com/atomic-habits',
    description: 'A practical framework for building good habits and breaking bad ones.'
  },
  {
    title: 'Deep Work (Cal Newport)',
    url: 'https://www.calnewport.com/books/deep-work/',
    description: 'A case for focused, distraction-free work in a noisy world.'
  },
  {
    title: 'Huberman Lab Podcast',
    url: 'https://www.hubermanlab.com/',
    description: 'Science-based tools for everyday life, hosted by a Stanford neuroscientist.'
  },
  {
    title: 'Naval Podcast',
    url: 'https://nav.al/podcast',
    description: 'Naval Ravikant on wealth, happiness, and philosophy.'
  },
  {
    title: 'freeCodeCamp',
    url: 'https://www.freecodecamp.org/',
    description: 'Free coding curriculum and certifications for aspiring developers.'
  },
  {
    title: 'Coursera',
    url: 'https://www.coursera.org/',
    description: 'Online courses and certificates from top universities and companies.'
  }
];

const HEALTH_TIPS = [
  'Drink a glass of water as soon as you wake up to kickstart hydration.',
  'Aim for at least 7-9 hours of sleep for optimal recovery and focus.',
  'A short 10-minute walk after meals can help regulate blood sugar levels.',
  'Stretch for 5 minutes before bed to improve flexibility and reduce tension.',
  'Prioritize protein at breakfast to reduce cravings later in the day.',
  'Take the stairs instead of the elevator when you can — small movement adds up.',
  'Practice box breathing (4-4-4-4) for a minute to reset your nervous system before a stressful task.',
  'Batch your meal prep on Sundays to make healthy eating easier all week.',
  'Get natural sunlight within an hour of waking to support your circadian rhythm.',
  'Limit screens for 30 minutes before bed to improve sleep quality.',
  'Do a quick posture check every hour if you sit at a desk most of the day.',
  'Swap one sugary drink a day for water or unsweetened tea.',
  'Add a mobility warm-up before workouts to reduce injury risk.',
  'Track your workouts, even briefly, to notice patterns and stay consistent.',
  'Eat slowly and without screens at least once a day to improve digestion and satiety.',
  'Incorporate 2 minutes of deep breathing after waking up to reduce morning cortisol spikes.',
  'Keep a consistent sleep and wake time, even on weekends.',
  'Add a serving of leafy greens to at least one meal a day.',
  'Take short movement breaks every 45-60 minutes if you work at a computer.',
  'Set a recurring reminder to stand and stretch during long meetings.'
];

module.exports = {
  HN_QUERIES,
  AI_RSS_FEEDS,
  AI_RESOURCES,
  STOCK_RSS_FEEDS,
  ZENQUOTES_URL,
  MOTIVATION_RESOURCES,
  HEALTH_TIPS
};
