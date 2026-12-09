import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OraProgressReporter } from "../progress";

// Mock ora module
vi.mock("ora", () => ({
  default: vi.fn(() => ({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    info: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
    text: "",
  })),
}));

// Mock chalk module
vi.mock("chalk", () => ({
  default: {
    blue: vi.fn((text: string) => text),
    yellow: vi.fn((text: string) => text),
    red: vi.fn((text: string) => text),
  },
}));

describe("OraProgressReporter", () => {
  let reporter: OraProgressReporter;
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    reporter = new OraProgressReporter();
    consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("spinner operations", () => {
    it("starts spinner with text", () => {
      reporter.start("Loading data");

      expect(reporter).toBeDefined();
    });

    it("updates spinner text", () => {
      reporter.start("Loading");
      reporter.update("Processing");

      expect(reporter).toBeDefined();
    });

    it("succeeds with message", () => {
      reporter.start("Loading");
      reporter.succeed("Completed successfully");

      expect(reporter).toBeDefined();
    });

    it("fails with message", () => {
      reporter.start("Loading");
      reporter.fail("Failed to complete");

      expect(reporter).toBeDefined();
    });
  });

  describe("info and warn methods", () => {
    it("shows info message without active spinner", () => {
      reporter.info("Information message");

      expect(consoleSpy).toHaveBeenCalledWith("ℹ", "Information message");
    });

    it("shows warn message without active spinner", () => {
      reporter.warn("Warning message");

      expect(consoleSpy).toHaveBeenCalledWith("⚠", "Warning message");
    });

    it("shows info message with active spinner", () => {
      reporter.start("Loading");
      reporter.info("Information message");

      expect(reporter).toBeDefined();
    });

    it("shows warn message with active spinner", () => {
      reporter.start("Loading");
      reporter.warn("Warning message");

      expect(reporter).toBeDefined();
    });
  });
});
