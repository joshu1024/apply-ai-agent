import { describe, it, expect } from "vitest";
import { JobSchema } from "../services/job.service.js";

describe("JobSchema tolerates messy model output", () => {
  const messy = {
    title: " Engineer ", company: null, location: ["Berlin", "Remote"], employmentType: "Contract",
    seniorityLevel: "staff", yearsExperienceRequired: "5+", salaryRange: 80000,
    requirements: [
      { skill: "React", importance: "nice-to-have", evidenceText: "x".repeat(500) },
      { skill: "Node" },
      { importance: "required" },
    ],
    responsibilities: [], techStack: [], notes: null,
  };
  const job = JobSchema.parse(messy);

  it("normalises scalar fields", () => {
    expect(job).toMatchObject({ title: "Engineer", location: "Berlin, Remote", seniorityLevel: "unspecified", yearsExperienceRequired: 5, salaryRange: "80000" });
  });
  it("truncates quotes and defaults importance", () => {
    expect(job.requirements[0]).toMatchObject({ importance: "required" });
    expect(job.requirements[0].evidenceText).toHaveLength(300);
  });
  it("keeps a requirement with no quote and drops one with no skill", () => {
    expect(job.requirements).toHaveLength(2);
    expect(job.requirements[1].evidenceText).toBe("");
  });
});