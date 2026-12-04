export const EDU_TERMS = [
  "algebra", "geometry", "calculus", "trigonometry", "statistics", "arithmetic", "fractions", "decimals", "equation", "theorem",
  "biology", "chemistry", "physics", "geology", "astronomy", "ecology", "genetics", "anatomy", "botany", "zoology",
  "history", "geography", "civics", "economics", "sociology", "psychology", "philosophy", "archaeology", "anthropology", "politics",
  "grammar", "literature", "vocabulary", "phonics", "spelling", "poetry", "essay", "novel", "rhetoric", "syntax",
  "library", "textbook", "notebook", "homework", "lecture", "seminar", "tutorial", "syllabus", "semester", "scholar",
  "academy", "campus", "classroom", "science", "lesson", "quiz", "exam", "study", "research", "learning",
  "mentor", "teacher", "student", "diploma", "college", "faculty", "lab", "course", "lessons", "reading",
  "writing", "spanish", "french", "latin", "german", "music", "melody", "rhythm", "harmony", "theory",
  "atoms", "molecule", "enzyme", "photosynthesis", "gravity", "energy", "velocity", "magnet", "circuit", "planet",
  "galaxy", "orbit", "climate", "volcano", "fossil", "mineral", "habitat", "organism", "cell", "protein",
  "coding", "logic", "robotics", "network", "data", "binary", "pixel", "digital", "puzzle", "memory",
  "atlas", "compass", "timeline", "journal", "archive", "glossary", "index", "chapter", "paragraph", "outline",
];

export const isValidLabel = (s) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s);

const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

// style: "two" (word-word), "num" (word + digits), "one" (single word)
export function genSubdomain(rng = Math.random, style = "two") {
  const a = pick(EDU_TERMS, rng);
  if (style === "one") return a;
  if (style === "num") return a + (10 + Math.floor(rng() * 990));
  let b = pick(EDU_TERMS, rng);
  for (let i = 0; i < 5 && b === a; i++) b = pick(EDU_TERMS, rng);
  return `${a}-${b}`;
}

// Random domain among those in the host range (non-private, usable). Returns null if none.
export function pickDomain(rows, { min = 0, max = Infinity } = {}, rng = Math.random) {
  const pool = rows.filter((r) => r.status !== "private" && r.hosts >= min && r.hosts <= max);
  return pool.length ? pick(pool, rng) : null;
}
