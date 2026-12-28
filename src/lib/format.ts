export function formatPersonName(rawName?: string | null): string {
  if (!rawName) return '';
  const trimmed = rawName.trim();
  if (!trimmed) return '';

  // Check if it's "Lastname, Firstname" format
  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map(p => p.trim());
    if (parts.length === 2 && parts[0] && parts[1]) {
      if (parts[0].toLowerCase() === parts[1].toLowerCase()) {
        return parts[0];
      }
      return `${parts[1]} ${parts[0]}`.trim();
    }
  }

  return trimmed;
}
