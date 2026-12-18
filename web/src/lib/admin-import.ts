import { z } from "zod";

const positions: Record<string,string> = { forward:"F", defence:"D", defense:"D", goalie:"G" };
export const playerRow = z.object({
  team: z.string().trim().min(2).max(100).optional(),
  entry: z.uuid().optional(),
  name: z.string().trim().min(2).max(100),
  number: z.number().int().min(0).max(99).optional(),
  position: z.string().transform(p => positions[p.toLowerCase()] ?? p.toUpperCase()).pipe(z.enum(["F","D","G"])),
  email: z.union([z.literal(""),z.email()]).optional(),
});

export function previewRoster(text: string) {
  const rows: z.output<typeof playerRow>[] = [];
  const errors: string[] = [];
  const teams = new Set<string>();
  text.split(/\r?\n/).forEach((line,index) => {
    if (!line.trim()) return;
    const cells = line.split(line.includes("\t") ? "\t" : ",").map(c => c.trim());
    const [team,name,jersey,position,email] = cells;
    if (!rows.length && /^team( name)?$/i.test(team) && /^player( name)?$/i.test(name)) return;
    const row = playerRow.safeParse({ team,name,number:jersey ? Number(jersey) : undefined, position,email });
    if (!row.success || cells.length < 4 || cells.length > 5) {
      errors.push("Row " + (index+1) + ": Check team, player, number, position and optional email.");
      return;
    }
    teams.add(team.toLowerCase());
    rows.push(row.data);
  });
  return { rows, errors, teamCount: teams.size };
}

export const cad = (cents: number) => new Intl.NumberFormat("en-CA", {
  style: "currency", currency:"CAD", minimumFractionDigits:2, maximumFractionDigits:2,
}).format(cents/100);
