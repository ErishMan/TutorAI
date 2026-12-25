import { describe, it, expect } from "vitest";
import { CURRICULUM_TRACKS_GRAPH, isTrackUnlocked } from "../src/lib/curriculum";
import { sessionReducer, initialState } from "../src/hooks/useTutorSession";

describe("Curriculum Knowledge Graph", () => {
  it("defines all 8 core CS curriculum tracks with milestones and key concepts", () => {
    expect(CURRICULUM_TRACKS_GRAPH.length).toBe(8);

    const fundamentals = CURRICULUM_TRACKS_GRAPH.find(t => t.id === "fundamentals");
    expect(fundamentals).toBeDefined();
    expect(fundamentals?.milestones.length).toBeGreaterThan(0);
    expect(fundamentals?.milestones[0].keyConcepts.length).toBeGreaterThan(0);
  });

  it("evaluates prerequisite unlock conditions correctly", () => {
    // Fundamentals has no prerequisites, so it's always unlocked
    expect(isTrackUnlocked("fundamentals", [], [])).toBe(true);

    // Conditionals requires fundamentals
    expect(isTrackUnlocked("conditionals", [], [])).toBe(false);
    expect(isTrackUnlocked("conditionals", [], ["fundamentals"])).toBe(true);

    // Loops requires conditionals
    expect(isTrackUnlocked("loops", [], ["fundamentals"])).toBe(false);
    expect(isTrackUnlocked("loops", [], ["fundamentals", "conditionals"])).toBe(true);

    // OOP requires both functions and data_structures
    expect(isTrackUnlocked("oop", [], ["functions"])).toBe(false);
    expect(isTrackUnlocked("oop", [], ["functions", "data_structures"])).toBe(true);
  });

  it("updates curriculum context in sessionReducer", () => {
    const context = {
      trackId: "fundamentals",
      currentMilestoneId: "fund-1",
      completedMilestoneIds: ["fund-1"],
    };

    const nextState = sessionReducer(initialState, {
      type: "SET_CURRICULUM_CONTEXT",
      payload: context,
    });

    expect(nextState.curriculumContext).toEqual(context);
  });
});
