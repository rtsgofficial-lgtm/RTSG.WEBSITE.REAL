// Explicit editorial choices always win. Automatic slots choose distinct,
// newest-first stories whenever there are enough published articles.
export function resolveNewsPlacements<T extends { id: number; publishedAt?: Date | string | null; createdAt?: Date | string | null }>(
  articles: readonly T[],
  explicitBreaking?: T | null,
  explicitFeatured?: T | null,
) {
  const date = (article: T) => {
    const value = new Date(article.publishedAt ?? article.createdAt ?? 0).getTime();
    return Number.isFinite(value) ? value : 0;
  };
  const newest = [...articles].sort((a, b) => date(b) - date(a) || b.id - a.id);
  const breaking = explicitBreaking ?? newest.find(article => article.id !== explicitFeatured?.id) ?? explicitFeatured ?? newest[0] ?? null;
  const featured = explicitFeatured ?? newest.find(article => article.id !== breaking?.id) ?? breaking ?? newest[0] ?? null;
  return { breaking, featured };
}
