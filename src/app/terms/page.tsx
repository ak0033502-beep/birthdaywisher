import { Metadata } from "next";
import { PartyPage, PageHero } from "@/components/party/PartyPage";

export const metadata: Metadata = {
    alternates: { canonical: "/terms" },
    title: "Terms & Conditions, Pricing & Refund Policy | BirthdayWisher.fun",
    description:
        "Read the terms of service, Memory Vault digital cloud storage pricing, instant online delivery, and refund & cancellation policy for BirthdayWisher.fun.",
};

export default function TermsPage() {
    return (
        <PartyPage>
            <PageHero
                crumbs={[{ name: "Home", href: "/" }, { name: "Terms & Conditions" }]}
                eyebrow="📜 The friendly fine print"
                title={<>Terms &amp; Conditions</>}
                sub={<>Last Updated: December 2026</>}
            />
            <section className="bw-section" style={{ paddingTop: 10 }}>
                <div className="bw-container">
                    <div className="bw-card bw-paper" style={{ maxWidth: 940, margin: "0 auto" }}>
                        <div className="bw-prose bw-legacy is-wide">
                            <p>
                                Welcome to BirthdayWisher.fun. By accessing or using our website and digital services,
                                you agree to comply with and be bound by the following Terms &amp; Conditions.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">1. Acceptance of Terms</h2>
                            <p>
                                By accessing or using BirthdayWisher.fun (the &quot;Service&quot;), you agree to be bound
                                by these Terms. If you disagree with any part of the terms, you do not have permission
                                to access the Service.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">2. User Conduct &amp; Acceptable Use</h2>
                            <p>You agree not to use the Service to:</p>
                            <ul>
                                <li>
                                    Upload, post, or transmit any content that is unlawful, harmful, threatening,
                                    abusive, harassing, defamatory, vulgar, obscene, or otherwise objectionable.
                                </li>
                                <li>Upload explicit, NSFW, or illegal media in wishes or Memory Vault storage.</li>
                                <li>Impersonate any person or entity.</li>
                                <li>Upload content that infringes upon the intellectual property rights of others.</li>
                                <li>
                                    Attempt to bypass or exploit the self-destruct mechanism or access wishes you did
                                    not create or receive.
                                </li>
                            </ul>
                            <p>
                                We reserve the right to immediately terminate and delete any wish that violates these
                                guidelines without notice.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">3. Free Wishes &amp; Temporary Retention</h2>
                            <p>
                                Creating and sharing interactive birthday and anniversary surprises on
                                BirthdayWisher.fun is free. By default, free wishes automatically self-destruct{" "}
                                <strong>10 hours after first being opened</strong> by the recipient (or after 7 days if
                                left unopened, unless scheduled for a future unlock date up to 60 days ahead) to protect
                                user privacy.
                            </p>
                            <p>
                                While we strive for high uptime, the Service is provided on an &quot;AS IS&quot; and
                                &quot;AS AVAILABLE&quot; basis. Always keep personal copies of original photos, videos,
                                and voice notes on your own device.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">
                                4. Paid Memory Vault, Pricing &amp; Instant Digital Delivery
                            </h2>
                            <p>
                                Creators or recipients may optionally purchase a one-time{" "}
                                <strong>Memory Vault</strong> cloud-storage keepsake pass to extend a wish&apos;s online
                                retention beyond the standard 10-hour window:
                            </p>
                            <ul>
                                <li>
                                    <strong>India (INR):</strong> ₹49 for 30 Days · ₹149 for 1 Full Year (365 Days) —
                                    one-time payment, no recurring auto-debit.
                                </li>
                                <li>
                                    <strong>United Kingdom (GBP):</strong> £1.99 for 30 Days · £3.99 for 1 Full Year
                                    (365 Days) — one-time payment, no recurring auto-debit.
                                </li>
                                <li>
                                    <strong>Global (USD):</strong> $2.49 for 30 Days · $4.99 for 1 Full Year (365 Days)
                                    — one-time payment, no recurring auto-debit.
                                </li>
                            </ul>
                            <p>
                                <strong>Delivery &amp; Shipping Policy:</strong> Memory Vault is a 100% online digital
                                software service. There is <strong>no physical shipping</strong>. Upon payment
                                confirmation through our payment partner (Razorpay), your wish link&apos;s extended
                                expiration date unlocks <strong>instantly online</strong> within seconds.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">5. Refund &amp; Cancellation Policy</h2>
                            <p>
                                Because Memory Vault is an instant digital cloud-hosting upgrade that activates
                                immediately upon payment, completed unlocks are generally non-cancellable once active.
                                However, customer satisfaction and fair billing come first:
                            </p>
                            <ul>
                                <li>
                                    If your payment was deducted twice (duplicate charge), or if a technical error
                                    prevented your wish from unlocking in Memory Vault, please email us within{" "}
                                    <strong>7 days</strong> of the transaction with your Wish link/ID or Razorpay
                                    Payment ID.
                                </li>
                                <li>
                                    Verified refund requests are approved promptly and credited back to your original
                                    payment method (UPI, card, or bank account) within{" "}
                                    <strong>5–7 business days</strong>.
                                </li>
                                <li>
                                    Memory Vault passes are strictly one-time purchases — there is no subscription
                                    auto-renewal to cancel.
                                </li>
                            </ul>

                            <h2 className="text-2xl font-bold mt-12 mb-4">6. Intellectual Property</h2>
                            <p>
                                The Service and its original platform code, games, and design (excluding User Content)
                                remain the property of BirthdayWisher.fun. You retain full ownership of all text,
                                photos, videos, and voice notes you upload.
                            </p>

                            <h2 className="text-2xl font-bold mt-12 mb-4">7. Changes &amp; Billing Contact</h2>
                            <p>
                                We may update these Terms periodically by updating the &quot;Last Updated&quot; date at
                                the top of this page. For any billing, refund, or support questions, contact us at{" "}
                                <a href="mailto:hello@birthdaywisher.fun">hello@birthdaywisher.fun</a>.
                            </p>
                        </div>
                    </div>
                </div>
            </section>
        </PartyPage>
    );
}
