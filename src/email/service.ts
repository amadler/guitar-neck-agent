import nodemailer from "nodemailer";

function getTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "localhost",
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

export const emailService = {
  async sendPasswordResetEmail(recipientEmail: string, token: string): Promise<void> {
    const resetUrl = `${process.env.APP_URL ?? "http://localhost:4200"}/reset-password?token=${token}`;

    // W dev: loguj do konsoli zamiast wysyłać
    if (process.env.NODE_ENV !== "production") {
      console.log("[EMAIL] Password reset link:", resetUrl);
      console.log("[EMAIL] Token:", token);
      return;
    }

    const transporter = getTransporter();
    await transporter.sendMail({
      from: process.env.SMTP_FROM ?? "noreply@gitarneck.pl",
      to: recipientEmail,
      subject: "Reset hasła — GitAr Neck",
      text: `Kliknij w link aby zresetować hasło: ${resetUrl}\n\nLink wygasa po 1 godzinie.`,
      html: `<p>Kliknij w link aby zresetować hasło:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>Link wygasa po 1 godzinie.</p>`,
    });
  },
};