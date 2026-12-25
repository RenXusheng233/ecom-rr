import StripePaymentForm, { type PaymentFormProps } from './StripePaymentForm'

export default function PaymentForm(props: PaymentFormProps) {
  return (
    <>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800">
        <h2 className="font-semibold">Stripe test mode</h2>
        <p className="mt-1">
          Use this test card only. Never enter real card details.
        </p>
        <p className="my-2 select-all font-mono text-lg font-semibold tracking-wide">
          4242 4242 4242 4242
        </p>
        <p>Use any future expiry date and any three-digit CVC.</p>
      </div>
      <StripePaymentForm {...props} />
    </>
  )
}
