import { terms } from "./terms.js";
export const courseFlavor = (text: string) =>
  String(text).replace(/\btracks?\b/gi, (word) => (word.endsWith("s") ? "chapters" : "chapter"));
export const passCount = (n: number, total: number) => `${n} of ${total} passed`;
export const challengeCount = (n: number) => `${n} ${n === 1 ? "challenge" : "challenges"}`;
export const attemptSummary = (n: number, pass: number, total: number) =>
  `${n} ${n === 1 ? "attempt" : "attempts"} · pass mark ${pass} of ${total}`;
export const passMark = (pass: number, total: number) => `Pass mark: ${pass} of ${total} points.`;
export const coachChecklist = (name: string) => `What Coach ${name} looks for`;
export const roundFeedback = (n: number) => `Round ${n} feedback`;
export const limitReset = (time: string) =>
  `The agent's usage limit was reached. It resets at ${time}.`;
export const characterCount = (value: string | number, max: string | number) =>
  `${value} / ${max} characters`;
export const totalCharacters = (value: string, max: string) =>
  `${value} / ${max} characters in all`;
export const answerLimit = (section: string, total: string) =>
  `The answer is too long. Keep each section under ${section} characters and the whole answer under ${total}.`;
export const points = (score: number, max: number) => `${score} / ${max} points`;
export const challengesCopy = {
  yourAnswer: "Your answer",
  submitAnswer: "Submit answer",

  sendFailed: "The answer was not sent.",
  submitYourAnswer: "Submit your answer?",
  submitHint: "Your coach uses the challenge checklist. Your draft is cleared once it is sent.",
  blankSections: "Blank sections earn no points:",
  keepEditing: "Keep editing",
  submit: "Submit",
  challenges: terms.challenges,
  noChallengesYet: "No challenges yet",
  addChallenges: terms.addChallenges,
  best: "Best",
  loadingChallenges: "Loading challenges",
  empty: "This course has no challenges yet.",
  loadingCourse: "Loading course",
  courseNotFound: "Course not found",
  home: terms.home,
  unavailable: "Open this course from Home to check why it is unavailable.",
  course: terms.course,
  updated: "This challenge was updated after you answered. Start a new attempt.",
  usageLimit: "The agent's usage limit was reached. Try again later.",
  agentUnavailable: "The grading agent is not available. Check your setup with",
  signIn: "The grading agent needs you to sign in. Check your setup with",
  missingFolder:
    "The course folder could not be read. Check that it is still there, then try again.",
  interrupted: "Grading stopped before it finished.",
  invalidResponse: "The grader's answer could not be used.",
  invalidAnswer: "The answer does not fit this challenge. Start a new attempt.",
  gradingFailed: "Grading failed.",
  startAgain: "Start again",
  retry: "Retry",
  gradingDidNotStart: "Grading did not start.",
  round: "Round",
  count50XP: "+50 XP",
  gaps: "Gaps",
  followUpQuestions: "Follow-up questions",
  answerWhatYouCanRound2: "Answer what you can. Round 2 looks again only at what round 1 missed.",
  answerFollowUps: "Answer follow-ups",
  finishWithoutAnswering: "Finish without answering",
  theRequestFailed: "The request failed.",
  finishThisAttempt: "Finish this attempt?",
  yourRound1ScoreStandsAnd: "Your round 1 score stands, and the reference will be shown.",
  keepAnswering: "Keep answering",
  finish: "Finish",
  finalResult: "Final result",
  passed: "Passed",
  notPassedYet: "Not passed yet",
  oneValid: "One valid",
  exampleHint: "Other answers that meet the same properties score just as well.",
  theFullChecklist: "The full checklist",
  tryAgain: "Try again",
  attempt: "Attempt",
  olderAttempt: "This challenge has changed since this attempt.",
  checkingYourAnswer: "Checking your answer…",
  openTask: "Open task",
  new: "New",
  inProgress: "In progress",
  failed: "Failed",
  complete: "Complete",
  removed: "This challenge was removed from the course.",
  yourAttempts: "Your attempts",
  olderVersion: "Older version",
  loadingChallenge: "Loading challenge",
  challengeNotFound: "Challenge not found",
  loadingAttempt: "Loading attempt",
};
