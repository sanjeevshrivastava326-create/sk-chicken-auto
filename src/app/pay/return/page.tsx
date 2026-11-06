// Public landing page for the provider's optional customer redirect. A redirect
// is never proof of payment: only signature-verified webhooks post funds.
export default function PaymentReturn() {
  return (
    <main className="login-page">
      <section className="login-panel">
        <div className="login-box">
          <p className="eyebrow">SK CHICKEN</p>
          <h2>Thank you</h2>
          <p>
            Your payment is being confirmed with the payment provider. You will
            receive a confirmation once it is verified. You can close this page.
          </p>
        </div>
      </section>
    </main>
  );
}
