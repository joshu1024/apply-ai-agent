import { Request } from "express";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
  };
}

export interface JwtPayload {
  id: string;
  email: string;
  role: string;
}

export interface AgentStep {
  step: string;
  status: "pending" | "running" | "complete" | "failed" | "skipped";
  message: string;
  data?: any;
  timestamp: string;
}

export interface AgentState {
  applicationId: string;
  userId: string;
  cvText: string;
  jobDescription: string;
  jobTitle: string;
  company: string;
  steps: AgentStep[];
  matchScore?: number;
  skillGaps?: string[];
  strengths?: string[];
  companyResearch?: any;
  coverLetter?: string;
  interviewQuestions?: string[];
  learningPlan?: string[];
  report?: string;
  complete: boolean;
  iterations: number;
  error?: string;
}

export interface ToolResult {
  success: boolean;
  data?: any;
  error?: string;
  retryable: boolean;
  userActionRequired?: boolean;
}