import { terms } from "./terms.js";
export const questionReport = "Report a problem with this question";
export const practiceHint = " Questions you already got right earn no XP.";
export const answered = (done: number, total: number) => `${done} of ${total} answered`;
export const scoreOf = (done: number, total: number) => `${done} of ${total}`;
export const questionOf = (n: number, total: number) => `Question ${n} of ${total}`;
export const replayCount = (count: number, title: string) => `${count} questions · ${title}`;
export const sessionLimit = (count: number) => `This session supports up to ${count} questions.`;
export const newBest = (score: string) => `New best: ${score}`;
export const replayTitle = (name: string, topic: string) => `${name} · ${topic}`;
export const bestScore = (score: string) => `Best: ${score}`;
export const correctScore = (score: string) => `You answered ${score} correctly`;
export const practiceCopy = {
  loadingQuestions: "Loading questions",
  checkYourself: terms.checkYourself,
  noQuestions: "No questions for this lesson yet.",
  resetQuestions: "Reset questions",
  resetHint: "Answer them again for practice.",
  addPractice: terms.addPractice,
  costHint: "This runs the configured agent and may cost money.",
  backToTheLesson: "Back to the lesson",

  best: "Best:",
  practiceExpired: "This practice session expired. Start again.",
  expired: "This session expired. Start again.",
  start: "Start",
  tooFewQuestions: "This lesson needs at least two questions to practise again.",
  firstScoreRecorded: "First score recorded",
  youMatchedYourBest: "You matched your best",
  newPersonalBest: "New personal best!",
  sessionIncomplete: "Session incomplete",
  questionsAnswered: "Questions answered",
  newQuestion: "New question",
  lastTimeCorrect: "Last time: correct",
  lastTimeMissed: "Last time: missed",
  next: "Next",
  scores: "Scores",
  yourBest: "Your best",
  lastTime: "Last time",
  thisRound: "This round",
  noneYet: "None yet",
};
