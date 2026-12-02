export class AppError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "AppError";
  }
}
export class RunAbortedError extends Error {
  constructor() {
    super("Run aborted");
  }
}