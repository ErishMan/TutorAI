import { Difficulty } from "@/types";

export interface CurriculumMilestone {
  id: string;
  title: string;
  description: string;
  keyConcepts: string[];
  starterPrompt: string;
}

export interface CurriculumTrack {
  id: string;
  title: string;
  description: string;
  difficulty: Difficulty;
  prerequisites: string[]; // Track IDs
  milestones: CurriculumMilestone[];
}

export const CURRICULUM_TRACKS_GRAPH: CurriculumTrack[] = [
  {
    id: "fundamentals",
    title: "Programming Fundamentals",
    description: "Variables, primitive data types, expressions, and the notional machine.",
    difficulty: "beginner",
    prerequisites: [],
    milestones: [
      {
        id: "fund-1",
        title: "Variables & Memory Model",
        description: "How names bind to values and how assignment updates program state.",
        keyConcepts: ["Variables", "Assignment", "Memory binding"],
        starterPrompt: "I want to start the Programming Fundamentals track. Can you teach me about variables and how the computer stores values?",
      },
      {
        id: "fund-2",
        title: "Data Types & Operators",
        description: "Integers, floats, strings, booleans, and mathematical expressions.",
        keyConcepts: ["Data types", "Type casting", "Arithmetic operators"],
        starterPrompt: "Let's explore data types and operators. How does the language distinguish numbers from text?",
      },
      {
        id: "fund-3",
        title: "Console I/O & Program Flow",
        description: "Reading input, printing outputs, and linear step-by-step execution.",
        keyConcepts: ["Standard output", "Standard input", "Sequence"],
        starterPrompt: "Can we practice taking input from the user and producing formatted output?",
      },
    ],
  },
  {
    id: "conditionals",
    title: "Conditionals & Logic",
    description: "Boolean logic, branching, truth tables, and decision making in code.",
    difficulty: "beginner",
    prerequisites: ["fundamentals"],
    milestones: [
      {
        id: "cond-1",
        title: "Comparison & Boolean Logic",
        description: "Evaluating truth values with ==, !=, <, >, and, or, not.",
        keyConcepts: ["Booleans", "Comparison operators", "Logical operators"],
        starterPrompt: "I'm starting the Conditionals & Logic track. How do boolean comparisons work?",
      },
      {
        id: "cond-2",
        title: "If / Elif / Else Branching",
        description: "Directing program execution down mutually exclusive paths.",
        keyConcepts: ["if statements", "elif chains", "else fallbacks"],
        starterPrompt: "Let's work through writing branching logic with if, elif, and else statements.",
      },
      {
        id: "cond-3",
        title: "Nested Decisions & Guard Clauses",
        description: "Handling edge cases and simplifying complex conditional logic.",
        keyConcepts: ["Nested conditionals", "Guard clauses", "Edge cases"],
        starterPrompt: "How can I structure complex conditions cleanly without getting tangled in deep nests?",
      },
    ],
  },
  {
    id: "loops",
    title: "Loops & Iteration",
    description: "Repetition, accumulator patterns, range sequences, and loop termination.",
    difficulty: "intermediate",
    prerequisites: ["conditionals"],
    milestones: [
      {
        id: "loop-1",
        title: "While Loops & Termination",
        description: "Repeating code while a condition is true and avoiding infinite loops.",
        keyConcepts: ["while loop", "Loop counter", "Termination condition"],
        starterPrompt: "I'm ready for the Loops & Iteration track. How do while loops work and how do I prevent infinite loops?",
      },
      {
        id: "loop-2",
        title: "For Loops & Sequences",
        description: "Iterating through ranges, strings, and elements systematically.",
        keyConcepts: ["for loop", "Iteration", "Range sequences"],
        starterPrompt: "Can you guide me through for loops and iterating through sequences?",
      },
      {
        id: "loop-3",
        title: "The Accumulator Pattern",
        description: "Building running totals, filtered subsets, and tracking extrema.",
        keyConcepts: ["Accumulator pattern", "Loop invariants", "Min/Max tracking"],
        starterPrompt: "Let's practice the accumulator pattern with a challenge in the sandbox.",
      },
    ],
  },
  {
    id: "data_structures",
    title: "Collections & Data Structures",
    description: "Lists, arrays, dictionaries, hash maps, sets, and key-value modeling.",
    difficulty: "intermediate",
    prerequisites: ["loops"],
    milestones: [
      {
        id: "ds-1",
        title: "Lists & Dynamic Arrays",
        description: "Indexing, slicing, appending, mutating, and traversal.",
        keyConcepts: ["Zero-based indexing", "List mutation", "Slicing"],
        starterPrompt: "I'm starting Collections & Data Structures. How do lists and indexing work under the hood?",
      },
      {
        id: "ds-2",
        title: "Dictionaries & Key-Value Maps",
        description: "Associative lookups, key collisions, and structured records.",
        keyConcepts: ["Key-value pairs", "Lookup complexity", "Nested dictionaries"],
        starterPrompt: "Let's dive into dictionaries. When should I choose a dictionary over a list?",
      },
      {
        id: "ds-3",
        title: "Sets & Unique Collections",
        description: "Membership testing, deduplication, union, and intersection.",
        keyConcepts: ["Sets", "O(1) membership test", "Set operations"],
        starterPrompt: "How do sets work and why are lookups faster in sets than lists?",
      },
    ],
  },
  {
    id: "functions",
    title: "Functions & Scope",
    description: "Modular decomposition, parameters, return contracts, and variable scope.",
    difficulty: "intermediate",
    prerequisites: ["loops"],
    milestones: [
      {
        id: "fn-1",
        title: "Signatures & Return Values",
        description: "Distinguishing function return values from console prints.",
        keyConcepts: ["Function signature", "Parameters", "Return vs Print"],
        starterPrompt: "I want to explore Functions & Scope. What is the fundamental difference between returning a value and printing it?",
      },
      {
        id: "fn-2",
        title: "Local vs Global Scope",
        description: "Frame lifetime, variable isolation, and preventing side effects.",
        keyConcepts: ["Local scope", "Global scope", "Call stack frames"],
        starterPrompt: "How does variable scope work inside functions and what happens when names shadow each other?",
      },
      {
        id: "fn-3",
        title: "Composition & Helper Functions",
        description: "Breaking complex algorithms into readable, testable micro-functions.",
        keyConcepts: ["Single responsibility", "Helper functions", "Refactoring"],
        starterPrompt: "Can you give me a coding challenge where I need to break the problem into smaller helper functions?",
      },
    ],
  },
  {
    id: "oop",
    title: "Object-Oriented Programming",
    description: "Custom types, instance state, methods, encapsulation, and inheritance.",
    difficulty: "advanced",
    prerequisites: ["functions", "data_structures"],
    milestones: [
      {
        id: "oop-1",
        title: "Classes & Instance State",
        description: "Defining custom types, constructors, and encapsulating data in self/this.",
        keyConcepts: ["Class definition", "Constructor (__init__)", "Instance attributes"],
        starterPrompt: "I'm starting Object-Oriented Programming. What is a class and how does instance state work?",
      },
      {
        id: "oop-2",
        title: "Instance Methods & Encapsulation",
        description: "Writing methods that query and mutate internal state safely.",
        keyConcepts: ["Methods", "Encapsulation", "State invariants"],
        starterPrompt: "Let's build a class with methods that modify internal state in the sandbox.",
      },
      {
        id: "oop-3",
        title: "Inheritance & Polymorphism",
        description: "Reusing logic via base classes, method overriding, and polymorphism.",
        keyConcepts: ["Inheritance", "Super calls", "Polymorphism"],
        starterPrompt: "How does inheritance work and when should I use composition instead?",
      },
    ],
  },
  {
    id: "recursion",
    title: "Recursion & Call Stacks",
    description: "Self-referential algorithms, base cases, and call stack visualization.",
    difficulty: "advanced",
    prerequisites: ["functions"],
    milestones: [
      {
        id: "rec-1",
        title: "The Anatomy of Recursion",
        description: "Base case, recursive step, and call stack memory frames.",
        keyConcepts: ["Base case", "Recursive step", "Stack overflow"],
        starterPrompt: "I'm ready to learn Recursion. Can we trace what happens on the call stack step-by-step?",
      },
      {
        id: "rec-2",
        title: "Divide-and-Conquer",
        description: "Subproblem reduction, tree branching, and merging partial answers.",
        keyConcepts: ["Divide-and-conquer", "Binary recursion", "Subproblems"],
        starterPrompt: "Can you give me a classic recursive problem to implement in the editor?",
      },
      {
        id: "rec-3",
        title: "Memoization & Dynamic State",
        description: "Eliminating redundant recursive subtrees with lookup caching.",
        keyConcepts: ["Memoization", "Overlapping subproblems", "Recursion trees"],
        starterPrompt: "How does memoization transform exponential recursion into linear time?",
      },
    ],
  },
  {
    id: "algorithms",
    title: "Algorithm Optimization",
    description: "Time & space complexity (Big-O), search, sorting, and trade-offs.",
    difficulty: "advanced",
    prerequisites: ["recursion", "data_structures"],
    milestones: [
      {
        id: "algo-1",
        title: "Big-O Notation & Complexity",
        description: "Reasoning about asymptotic growth: O(1), O(log n), O(n), O(n^2).",
        keyConcepts: ["Big-O notation", "Time complexity", "Space complexity"],
        starterPrompt: "I'm starting Algorithm Optimization. How do I analyze the Big-O time and space complexity of code?",
      },
      {
        id: "algo-2",
        title: "Binary Search & Logarithmic Time",
        description: "Halving search spaces on ordered collections and handling off-by-one errors.",
        keyConcepts: ["Binary search", "O(log n)", "Pointers and midpoints"],
        starterPrompt: "Let's implement binary search together and discuss why it requires sorted data.",
      },
      {
        id: "algo-3",
        title: "Two-Pointer & Sliding Window",
        description: "Optimizing nested loops from O(n^2) down to linear O(n) passes.",
        keyConcepts: ["Two pointers", "Sliding window", "In-place optimization"],
        starterPrompt: "Can you introduce the two-pointer technique with an exercise in the sandbox?",
      },
    ],
  },
];

export function isTrackUnlocked(
  trackId: string,
  masteredConcepts: string[],
  completedTrackIds: string[]
): boolean {
  const track = CURRICULUM_TRACKS_GRAPH.find(t => t.id === trackId);
  if (!track || track.prerequisites.length === 0) return true;
  return track.prerequisites.every(prereqId => completedTrackIds.includes(prereqId));
}
