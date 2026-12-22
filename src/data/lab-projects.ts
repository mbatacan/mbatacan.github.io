export interface LabProject {
  title: string;
  description: string;
  status: 'completed' | 'in-progress' | 'idea';
  href?: string; // omitted while there's nothing live to link to yet
}

export const LAB_PROJECTS: LabProject[] = [
  {
    title: 'Fool the Classifier',
    description: 'Draw something and see if a neural net can guess it.',
    status: 'completed',
    href: '/lab/fool-the-classifier',
  },
  {
    title: 'about-me',
    description: 'A Python/LangChain project — for when you\'re too lazy to talk about yourself.',
    status: 'completed',
    href: 'https://github.com/mbatacan/about-me',
  },
  {
    title: 'Race an RL Paddler',
    description: 'An RL agent that steers an outrigger canoe.',
    status: 'completed',
    href: '/lab/rl-paddler',
  },
  {
    title: 'KAI',
    description: 'A multi-agent system that works through Kaggle competitions end to end.',
    status: 'completed',
    href: '/lab/kai',
  },
  {
    title: 'Silly Stat of the Day',
    description: 'One bogus correlation a day, picked from thousands of searched pairs, with a note on why it means nothing.',
    status: 'completed',
    href: '/lab/silly-stats',
  },
  {
    title: 'open-edge',
    description: 'A calisthenics training tracker.',
    status: 'in-progress',
  },
  {
    title: 'dot',
    description: 'Dotfiles and config for the tools I use day to day.',
    status: 'in-progress',
  },
  {
    title: 'brolouge',
    description: 'Fine-tune a local LLM on your own chats so it talks like you, with the privacy design and the tuning lessons.',
    status: 'completed',
    href: '/lab/brolouge',
  },
  {
    title: 'Pretty-Print Logger',
    description: 'A Python logging library that pretty-prints its output — logging that\'s actually fun to read.',
    status: 'idea',
  },
  {
    title: 'Fantasy Football Modeler',
    description: 'General sports analytics and modeling for fantasy football.',
    status: 'in-progress',
  },
  {
   title: 'Moshimoshi',
   description: 'Daily language practice with daily diary entry, reading, and corrections.',
   status: 'in-progress',
  },
  {
   title: 'cornerstone',
   description: 'data science and ml template repo', 
   status: 'completed',
   href: 'https://github.com/mbatacan/cornerstone'
  },
];
