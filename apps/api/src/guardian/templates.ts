import { fmtUsd } from '../common/json';

/** Guardian messages are informational only: SMS / e-mail sent from a no-reply sender, nothing to answer. */
export interface Template {
  title: string;
  body: string;
}

export function fieldAgentHold(amount: number, name: string): Template {
  return {
    title: '⚠️ Retrait suspendu',
    body: `Retrait de ${fmtUsd(amount)} pour ${name} suspendu par MOKENGELI. Ne remettez pas l'argent. Demandez une pièce d'identité au client et contactez le support agents.`,
  };
}

export function fieldAgentVerify(amount: number, name: string): Template {
  return {
    title: "🔎 Vérification d'identité",
    body: `Vérifiez l'identité du client (${name}) avant de remettre ${fmtUsd(amount)}.`,
  };
}

export function victim(phones: string[], amount: number): Template {
  const plural = phones.length > 1;
  return {
    title: '⚠️ Alerte MOKENGELI',
    body:
      `${plural ? 'Les numéros' : 'Le numéro'} ${phones.join(', ')} à qui vous avez envoyé ${fmtUsd(amount)} ${plural ? 'sont signalés comme frauduleux' : 'est signalé comme frauduleux'}. ` +
      "N'envoyez plus d'argent à ces numéros. Si l'on vous a promis un gain ou si quelqu'un s'est présenté comme agent Rawbank, rendez-vous dans une agence Rawbank.",
  };
}

export function holder(amount: number): Template {
  return {
    title: '🔒 Compte suspendu par précaution',
    body:
      `Votre compte a reçu ${fmtUsd(amount)} de plusieurs inconnus et l'argent est ressorti aussitôt. Il est suspendu par précaution. ` +
      "Présentez-vous dans une agence Rawbank avec une pièce d'identité. Vous êtes responsable des opérations faites avec votre compte : ne le prêtez à personne.",
  };
}

export const CHANNEL_NOTES: Record<string, string> = {
  SMS: 'par SMS',
  EMAIL: 'par e-mail',
};
