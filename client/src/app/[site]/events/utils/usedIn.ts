import { Goal } from "../../../../api/analytics/endpoints";

/** The goals that complete on this custom event. Event goals match the name exactly. */
export function goalsForEvent(goals: Goal[] | undefined, eventName: string): Goal[] {
  return (goals ?? []).filter(goal => goal.goalType === "event" && goal.config.eventName === eventName);
}
