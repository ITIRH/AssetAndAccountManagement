import { redirect } from 'next/navigation';

export default async function AssetViewRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/employee/${encodeURIComponent(id)}`);
}
