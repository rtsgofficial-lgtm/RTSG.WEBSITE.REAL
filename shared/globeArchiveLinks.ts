type ArchiveDestination = {
  category: string;
  directory?: string;
  label: string;
};

// The archive uses its seeded directory IDs, not the globe profile names.
// Fall back to the relevant region where the archive has no country directory.
const destinations: Readonly<Record<string, ArchiveDestination>> = {
  iran: { category: "west-asia-africa", directory: "iran", label: "Iran" },
  china: {
    category: "east-asia-oceania",
    directory: "china-communist",
    label: "Communist China",
  },
  "soviet-union": {
    category: "europe",
    directory: "russia-soviet",
    label: "Soviet Russia",
  },
  "united-states": {
    category: "americas",
    directory: "america",
    label: "United States",
  },
  europe: {
    category: "europe",
    directory: "european-union",
    label: "European Union",
  },
  "north-korea": {
    category: "east-asia-oceania",
    directory: "korea-north",
    label: "North Korea",
  },
  vietnam: {
    category: "east-asia-oceania",
    directory: "vietnam",
    label: "Vietnam",
  },
  laos: { category: "east-asia-oceania", label: "East Asia & Oceania" },
  angola: { category: "west-asia-africa", label: "West Asia & Africa" },
  venezuela: {
    category: "americas",
    directory: "venezuela",
    label: "Venezuela",
  },
  lebanon: {
    category: "west-asia-africa",
    directory: "lebanon",
    label: "Lebanon",
  },
  palestine: {
    category: "west-asia-africa",
    directory: "israel-palestine",
    label: "Israel & Palestine",
  },
  cuba: { category: "americas", directory: "cuba", label: "Cuba" },
  "burkina-faso": {
    category: "west-asia-africa",
    directory: "burkina-faso",
    label: "Burkina Faso",
  },
};

export function getGlobeArchiveLink(profileId: string) {
  const destination = destinations[profileId];
  if (!destination) return null;
  const params = new URLSearchParams({ category: destination.category });
  if (destination.directory) params.set("directory", destination.directory);
  return { ...destination, href: `/archive?${params}` };
}
