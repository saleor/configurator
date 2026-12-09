import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeploymentMetrics } from "../../core/deployment/types";
import type { DiffSummary } from "../../core/diff";
import { cliConsole } from "../console";
import { DeploymentSummaryReport } from "./deployment-summary";

vi.mock("../console", () => ({
  cliConsole: {
    box: vi.fn(),
  },
}));

describe("DeploymentSummaryReport", () => {
  let mockMetrics: DeploymentMetrics;
  let mockSummary: DiffSummary;

  beforeEach(() => {
    vi.clearAllMocks();

    const now = new Date("2024-01-01T10:00:00Z");

    mockMetrics = {
      duration: 5000,
      startTime: now,
      endTime: new Date(now.getTime() + 5000),
      stageDurations: new Map([
        ["Stage 1", 2000],
        ["Stage 2", 3000],
      ]),
      entityCounts: new Map([
        ["Product", { created: 5, updated: 2, deleted: 0 }],
        ["Category", { created: 0, updated: 1, deleted: 1 }],
      ]),
      stageResilience: new Map(),
      totalRateLimitHits: 0,
      totalRetries: 0,
      totalGraphQLErrors: 0,
      totalNetworkErrors: 0,
      operationResilience: new Map(),
    };

    mockSummary = {
      totalChanges: 9,
      creates: 5,
      updates: 3,
      deletes: 1,
      results: [],
    };
  });

  describe("display", () => {
    it("displays timing information", () => {
      const report = new DeploymentSummaryReport(mockMetrics, mockSummary);

      report.display();

      const boxCalls = vi.mocked(cliConsole.box).mock.calls;

      expect(boxCalls).toHaveLength(1);

      const [lines, title] = boxCalls[0];

      expect(title).toBe("📊 Deployment Summary");
      expect(lines).toContain("Duration: 5.0s");
      expect(lines.some((line) => line.includes("Started:"))).toBe(true);
      expect(lines.some((line) => line.includes("Completed:"))).toBe(true);
    });

    it("displays stage timing breakdown", () => {
      const report = new DeploymentSummaryReport(mockMetrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("Stage Timing:");
      expect(lines).toContain("• Stage 1: 2.0s");
      expect(lines).toContain("• Stage 2: 3.0s");
    });

    it("displays changes summary", () => {
      const report = new DeploymentSummaryReport(mockMetrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("Changes Applied:");
      expect(lines).toContain("• Created: 5 entities");
      expect(lines).toContain("• Updated: 3 entities");
      expect(lines.some((line: string) => line.includes("Deleted"))).toBe(false);
    });

    it("displays entity breakdown", () => {
      const report = new DeploymentSummaryReport(mockMetrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("By Entity Type:");
      expect(lines).toContain("• Product: 5 created, 2 updated");
      expect(lines).toContain("• Category: 1 updated, 1 only in Saleor");
    });

    it("handles no changes", () => {
      const noChangesSummary: DiffSummary = {
        totalChanges: 0,
        creates: 0,
        updates: 0,
        deletes: 0,
        results: [],
      };

      const report = new DeploymentSummaryReport(mockMetrics, noChangesSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("No changes were applied");
    });

    it("formats durations correctly", () => {
      const metrics: DeploymentMetrics = {
        ...mockMetrics,
        duration: 65500, // 1m 5.5s
      };

      const report = new DeploymentSummaryReport(metrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("Duration: 1m 6s");
    });

    it("formats millisecond durations", () => {
      const metrics: DeploymentMetrics = {
        ...mockMetrics,
        duration: 500,
      };

      const report = new DeploymentSummaryReport(metrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("Duration: 500ms");
    });

    it("handles empty metrics gracefully", () => {
      const emptyMetrics: DeploymentMetrics = {
        ...mockMetrics,
        stageDurations: new Map(),
        entityCounts: new Map(),
      };

      const report = new DeploymentSummaryReport(emptyMetrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).not.toContain("Stage Timing:");
      expect(lines).not.toContain("By Entity Type:");
    });

    it("only shows entity operations that occurred", () => {
      const metrics: DeploymentMetrics = {
        ...mockMetrics,
        entityCounts: new Map([["Product", { created: 5, updated: 0, deleted: 0 }]]),
      };

      const report = new DeploymentSummaryReport(metrics, mockSummary);

      report.display();

      const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

      expect(lines).toContain("• Product: 5 created");
      expect(lines).not.toContain("updated");
      expect(lines).not.toContain("deleted");
    });
  });
});

describe("DeploymentSummaryReport - Resilience Display", () => {
  let mockMetrics: DeploymentMetrics;
  let mockSummary: DiffSummary;

  beforeEach(() => {
    vi.clearAllMocks();

    const now = new Date("2024-01-01T10:00:00Z");

    mockMetrics = {
      duration: 5000,
      startTime: now,
      endTime: new Date(now.getTime() + 5000),
      stageDurations: new Map(),
      entityCounts: new Map(),
      stageResilience: new Map(),
      totalRateLimitHits: 0,
      totalRetries: 0,
      totalGraphQLErrors: 0,
      totalNetworkErrors: 0,
      operationResilience: new Map(),
    };

    mockSummary = {
      totalChanges: 1,
      creates: 1,
      updates: 0,
      deletes: 0,
      results: [],
    };
  });

  it("displays resilience stats when rate limits occurred", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalRateLimitHits: 5,
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Resilience Stats:");
    expect(lines).toContain("• Rate Limits: 5 handled");
  });

  it("displays resilience stats when retries occurred", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalRetries: 12,
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Resilience Stats:");
    expect(lines).toContain("• Retries: 12 attempts");
  });

  it("displays resilience stats when GraphQL errors occurred", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalGraphQLErrors: 3,
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Resilience Stats:");
    expect(lines).toContain("• GraphQL Errors: 3");
  });

  it("displays resilience stats when network errors occurred", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalNetworkErrors: 2,
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Resilience Stats:");
    expect(lines).toContain("• Network Errors: 2");
  });

  it("displays all resilience stats when multiple types occurred", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalRateLimitHits: 5,
      totalRetries: 12,
      totalGraphQLErrors: 3,
      totalNetworkErrors: 1,
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Resilience Stats:");
    expect(lines).toContain("• Rate Limits: 5 handled");
    expect(lines).toContain("• Retries: 12 attempts");
    expect(lines).toContain("• GraphQL Errors: 3");
    expect(lines).toContain("• Network Errors: 1");
  });

  it("displays top throttle operation hotspots", () => {
    const metrics: DeploymentMetrics = {
      ...mockMetrics,
      totalRateLimitHits: 3,
      totalRetries: 4,
      operationResilience: new Map([
        [
          "query products",
          { rateLimitHits: 2, retryAttempts: 3, graphqlErrors: 0, networkErrors: 0 },
        ],
        [
          "query categories",
          { rateLimitHits: 1, retryAttempts: 1, graphqlErrors: 0, networkErrors: 0 },
        ],
      ]),
    };

    const report = new DeploymentSummaryReport(metrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).toContain("Top Throttle Hotspots:");
    expect(lines).toContain("• query products: 2 rate limits, 3 retries");
    expect(lines).toContain("• query categories: 1 rate limits, 1 retries");
  });

  it("does not display resilience section when no events occurred", () => {
    const report = new DeploymentSummaryReport(mockMetrics, mockSummary);

    report.display();

    const [lines] = vi.mocked(cliConsole.box).mock.calls[0];

    expect(lines).not.toContain("Resilience Stats:");
  });
});
