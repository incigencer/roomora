export const SUBJECTS = [
  { id: "general", label: "General Study" },
  { id: "math", label: "Mathematics" },
  { id: "physics", label: "Physics" },
  { id: "cs", label: "Computer Science" },
  { id: "languages", label: "Languages" },
  { id: "exam", label: "Exam Preparation" },
  { id: "deep", label: "Deep Focus" },
  { id: "quiet", label: "Quiet Study" },
] as const;

export const SUBJECT_IDS: string[] = SUBJECTS.map((s) => s.id);
export const subjectLabel = (id: string) => SUBJECTS.find((s) => s.id === id)?.label ?? "General Study";

/** Room accent themes; each maps to CSS tokens in globals.css (`[data-room-theme]`). */
export const ROOM_THEMES = [
  { id: "lavender", label: "Lavender" },
  { id: "sage", label: "Sage" },
  { id: "peach", label: "Peach" },
  { id: "rose", label: "Rose" },
  { id: "sky", label: "Sky" },
] as const;
export const ROOM_THEME_IDS: string[] = ROOM_THEMES.map((t) => t.id);

export const VISIBILITY_LABEL = {
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
} as const;
