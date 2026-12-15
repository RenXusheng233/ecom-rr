import { SessionBoundary } from '@/components/AuthProvider'
import PaymentReturnStatus from '@/components/PaymentReturnStatus'

interface ReturnPageProps {
  searchParams: Promise<{ session_id?: string | string[] }>
}

export default async function ReturnPage({ searchParams }: ReturnPageProps) {
  const sessionId = (await searchParams).session_id
  if (typeof sessionId !== 'string' || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-full max-w-lg rounded-lg border border-gray-100 bg-white p-8 text-center shadow-lg">
          <p className="text-sm text-gray-500">No payment session was found.</p>
        </div>
      </div>
    )
  }

  return (
    <SessionBoundary requireFor={'/return?session_id=' + sessionId}>
      <PaymentReturnStatus key={sessionId} sessionId={sessionId} />
    </SessionBoundary>
  )
}
