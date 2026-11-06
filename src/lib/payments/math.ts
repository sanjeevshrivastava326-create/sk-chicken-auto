export function countedCash(notes: { value: string; count: number }[]) {
  let total = 0n;
  const seen = new Set<string>();
  for (const note of notes) {
    if (
      !/^\d{1,12}(\.\d{1,2})?$/.test(note.value) ||
      !Number.isSafeInteger(note.count) ||
      note.count < 0 ||
      note.count > 9999999
    )
      throw Error("Use valid denominations and non-negative whole note counts");
    const [whole, fraction = ""] = note.value.split(".");
    const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    if (value <= 0n || seen.has(value.toString()))
      throw Error("Duplicate or invalid denomination");
    seen.add(value.toString());
    total += value * BigInt(note.count);
  }
  return (
    (total / 100n).toString() + "." + (total % 100n).toString().padStart(2, "0")
  );
}
