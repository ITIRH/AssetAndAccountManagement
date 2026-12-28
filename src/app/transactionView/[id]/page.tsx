import { redirect } from 'next/navigation';

export default async function TransactionViewRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/asset/${encodeURIComponent(id)}`);
}
