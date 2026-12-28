import { redirect } from 'next/navigation';

export default async function SerialViewRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/asset/serial/${encodeURIComponent(id)}`);
}
