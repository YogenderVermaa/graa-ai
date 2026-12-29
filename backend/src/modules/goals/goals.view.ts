export class GoalsView {
  static list(goals: any[]) {
    return goals;
  }

  static detail(goal: any) {
    return goal;
  }

  static created(goal: any, advice: string) {
    return { goal, advice };
  }

  static deleted() {
    return { success: true };
  }
}
