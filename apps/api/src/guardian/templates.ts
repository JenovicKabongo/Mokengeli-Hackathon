import type { NotificationChoice } from '@mokengeli/shared';
import { fmtUsd } from '../common/json';

export interface Template {
  title: string;
  body: string;
  choices: NotificationChoice[];
}

export function fieldAgentHold(amount: number, name: string): Template {
  return {
    title: '⚠️ Retrait suspendu',
    body: `Retrait de ${fmtUsd(amount)} pour ${name} suspendu par MOKENGELI. Ne remettez pas l'argent. Demandez une pièce d'identité et contactez le support.`,
    choices: [
      { value: 'REFUSED', label: "J'ai refusé le retrait", tone: 'green' },
      { value: 'PAID_ANYWAY', label: "J'ai déjà payé", tone: 'red' },
    ],
  };
}

export function fieldAgentVerify(amount: number, name: string): Template {
  return {
    title: "🔎 Vérification d'identité",
    body: `Vérifiez l'identité du client (${name}) avant de remettre ${fmtUsd(amount)}.`,
    choices: [
      { value: 'VERIFIED', label: 'Identité vérifiée', tone: 'green' },
      { value: 'REFUSED', label: "J'ai refusé le retrait", tone: 'red' },
    ],
  };
}

export function victim(phones: string[], amount: number): Template {
  const plural = phones.length > 1;
  return {
    title: '⚠️ Alerte MOKENGELI',
    body: `${plural ? 'Les numéros' : 'Le numéro'} ${phones.join(', ')} à qui vous avez envoyé ${fmtUsd(amount)} ${plural ? 'sont signalés comme frauduleux' : 'est signalé comme frauduleux'}. Avez-vous été contacté par quelqu'un qui promettait un gain ou se présentait comme agent Rawbank ?`,
    choices: [
      { value: 'SCAMMED', label: "Oui, on m'a arnaqué", tone: 'red' },
      { value: 'LEGIT', label: 'Non, opération normale', tone: 'neutral' },
    ],
  };
}

export function holder(amount: number): Template {
  return {
    title: '🔒 Compte suspendu par précaution',
    body: `Votre compte a reçu ${fmtUsd(amount)} de plusieurs inconnus et l'argent est ressorti aussitôt. Il est suspendu par précaution. Avez-vous fait ces opérations pour quelqu'un d'autre ?`,
    choices: [
      { value: 'LENT', label: "Oui, quelqu'un me l'a demandé", tone: 'neutral' },
      { value: 'NOT_RECOGNIZED', label: 'Non', tone: 'red' },
    ],
  };
}

export const PREVENTION_MESSAGE =
  "Vous êtes responsable des opérations faites avec votre compte ; l'argent reçu venait de victimes d'arnaques.";

export const CHANNEL_NOTES: Record<string, string> = {
  SMS: 'par SMS',
  EMAIL: 'par e-mail',
};
