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

export function victim(phones: string[], amount: number, lang: string): Template {
  if (lang === 'ln') {
    // TODO: faire valider par un locuteur lingala
    return {
      title: '⚠️ Likebi ya MOKENGELI',
      body: `Nimero ${phones.join(', ')} oyo otindelaki ${fmtUsd(amount)} ezali na likambo ya bokosi. Moto moko alakaki yo ete olongi likabo, to amimonisaki lokola agent ya Rawbank ?`,
      choices: [
        { value: 'SCAMMED', label: 'Iyo, bakosi ngai', tone: 'red' },
        { value: 'LEGIT', label: 'Te, ezali malamu', tone: 'neutral' },
      ],
    };
  }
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

export function holderApp(amount: number): Template {
  return {
    title: '🔒 Compte suspendu par précaution',
    body: `Votre compte a reçu ${fmtUsd(amount)} de plusieurs inconnus et l'argent est ressorti aussitôt. Il est suspendu par précaution. Avez-vous fait ces opérations pour quelqu'un d'autre ?`,
    choices: [
      { value: 'LENT', label: "Oui, quelqu'un me l'a demandé", tone: 'neutral' },
      { value: 'NOT_RECOGNIZED', label: 'Non', tone: 'red' },
    ],
  };
}

export function holderSms(rebindDate: Date): Template {
  const d = rebindDate.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kinshasa' });
  return {
    title: 'SMS Rawbank',
    body: `Votre compte illicocash a été lié à un nouveau téléphone le ${d}. Était-ce vous ?`,
    choices: [
      { value: 'LENT', label: "Oui, j'ai confié mon compte à quelqu'un", tone: 'neutral' },
      { value: 'NOT_RECOGNIZED', label: 'Non, je ne reconnais pas ce téléphone', tone: 'red' },
    ],
  };
}

export const PREVENTION_MESSAGE =
  "Vous êtes responsable des opérations faites avec votre compte ; l'argent reçu venait de victimes d'arnaques.";

export const CHANNEL_NOTES: Record<string, string> = {
  AGENT_TERMINAL: 'via le terminal agent',
  APP_PUSH: "via l'app illicocash",
  SMS: "via SMS — l'app est liée à un autre téléphone",
  CALL_CENTER: "via le centre d'appels — l'app est liée à un autre téléphone",
};
