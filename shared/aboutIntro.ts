// The editorial introduction is a separate CMS revision so the previous About page stays intact.
export const ABOUT_EDITORIAL_SLUG = "about-editorial";
export const ABOUT_INTRO_TITLE = "About RTSG";
export const ABOUT_INTRO_MOTTO = "Primus Inter Pares";
export const ABOUT_INTRO_STATEMENT = "Independent Media. Uncompromising Analysis.";
export const ABOUT_INTRO_PARAGRAPHS = [
  "RTSG is an independent media collective dedicated to producing in-depth documentaries, investigative research, and critical commentary on the structures of power that govern our world. Our work spans political economy, history, philosophy, ideology, and contemporary affairs, bringing together rigorous research and compelling storytelling to explore subjects often overlooked, misrepresented, or oversimplified in mainstream discourse.",
  "Our approach is rooted in the belief that meaningful criticism must go beyond surface-level political disagreements. We seek to uncover the underlying systems, material conditions, and historical developments that give rise to the world we inhabit today. Whether examining the origins of political movements, the contradictions of modern capitalism, or the relationship between economic interests and political power, our objective remains the same: to provide our audience with the knowledge and perspectives necessary to think critically and independently.",
  "Through our documentaries, written publications, and original research, we aim to make complex ideas accessible without sacrificing their intellectual depth. We believe serious analysis should be engaging, thought-provoking, and available to anyone willing to question the world around them.",
];
export const ABOUT_INTRO_CONTENT = [
  ABOUT_INTRO_MOTTO,
  `**${ABOUT_INTRO_STATEMENT}**`,
  ...ABOUT_INTRO_PARAGRAPHS,
].join("\n\n");
