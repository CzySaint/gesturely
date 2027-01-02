/** Who made this, shown in the footer, on the home and demo pages, and in the contribution notice. */
export const TEAM = ["Alexander", "Cia", "Glen", "Millicent"] as const;
export const EVENT = "CMI Hackathon";
export const ENQUIRIES = process.env.NEXT_PUBLIC_CONTRIBUTE_EMAIL || "alexanderwilliam6970@gmail.com";
export const teamNames = `${TEAM.slice(0, -1).join(", ")} and ${TEAM[TEAM.length - 1]}`;
