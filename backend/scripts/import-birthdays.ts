/* eslint-disable no-console */
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import * as fs from 'fs';
import * as path from 'path';
import { Model } from 'mongoose';
import { AppModule } from '../src/app.module';
import { ContributionMemberStatus } from '../src/common/enums/contribution-member-status.enum';
import {
  ContributionMember,
  ContributionMemberDocument,
} from '../src/contributions/entities/contribution-member.schema';

/**
 * Importe les dates de naissance (jour + mois, sans année) des membres de la caisse
 * depuis un fichier texte.
 *
 * Format attendu, une ligne par personne :
 *   Prénom: 06 decembre<TAB>email@exemple.com
 *   Prénom: 5 janvier
 *
 * Association : e-mail + prénom cohérents, sinon prénom, sinon e-mail.
 * Exécution à blanc par défaut ; ajouter --apply pour écrire en base.
 *
 * Usage : npx ts-node scripts/import-birthdays.ts [chemin/vers/birth.txt] [--apply]
 */

const MONTHS: Record<string, number> = {
  janvier: 1,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const normalize = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

interface BirthdayEntry {
  line: number;
  firstName: string;
  day: number;
  month: number;
  email?: string;
}

interface MatchResult {
  entry: BirthdayEntry;
  member?: ContributionMemberDocument;
  reason?: string;
}

function parseLine(raw: string, line: number): BirthdayEntry | string {
  const [namePart, ...rest] = raw.split(':');
  if (!namePart || rest.length === 0) return `ligne ${line} : format « Prénom: JJ mois » attendu`;

  const tail = rest.join(':');
  const [datePart, emailPart] = tail.split(/\t+/);
  const dateTokens = (datePart ?? '').trim().split(/\s+/);
  if (dateTokens.length < 2) return `ligne ${line} : date illisible (${datePart?.trim() ?? ''})`;

  const day = Number(dateTokens[0]);
  const month = MONTHS[normalize(dateTokens[1])];
  if (!Number.isInteger(day) || day < 1 || day > 31 || !month) {
    return `ligne ${line} : date invalide (${dateTokens.join(' ')})`;
  }
  if (day > DAYS_IN_MONTH[month - 1]) {
    return `ligne ${line} : jour ${day} inexistant pour le mois ${dateTokens[1]}`;
  }

  const email = emailPart?.trim().toLowerCase();
  return {
    line,
    firstName: namePart.trim(),
    day,
    month,
    email: email && email.includes('@') ? email : undefined,
  };
}

async function bootstrap(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const filePath =
    process.argv.find((arg) => !arg.startsWith('--') && arg !== process.argv[0] && arg !== process.argv[1]) ??
    path.resolve(__dirname, '../../birth.txt');

  if (!fs.existsSync(filePath)) {
    console.error(`Fichier introuvable : ${filePath}`);
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const members = app.get<Model<ContributionMemberDocument>>(
    getModelToken(ContributionMember.name),
  );

  try {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    const entries: BirthdayEntry[] = [];
    const parseErrors: string[] = [];
    lines.forEach((raw, index) => {
      if (!raw.trim()) return;
      const parsed = parseLine(raw, index + 1);
      if (typeof parsed === 'string') parseErrors.push(parsed);
      else entries.push(parsed);
    });

    const allMembers = await members.find().exec();
    const activeMembers = allMembers.filter(
      (member) => member.status === ContributionMemberStatus.ACTIVE,
    );
    const byEmail = new Map(activeMembers.map((member) => [member.email.toLowerCase(), member]));
    const byName = new Map<string, ContributionMemberDocument[]>();
    for (const member of activeMembers) {
      const key = normalize(member.name);
      byName.set(key, [...(byName.get(key) ?? []), member]);
    }

    // Association : e-mail + prénom cohérents, sinon prénom seul, sinon e-mail seul.
    const matches: MatchResult[] = entries.map((entry) => {
      const emailMember = entry.email ? byEmail.get(entry.email) : undefined;
      if (emailMember && normalize(emailMember.name) === normalize(entry.firstName)) {
        return { entry, member: emailMember };
      }
      const named = byName.get(normalize(entry.firstName)) ?? [];
      if (named.length === 1) return { entry, member: named[0] };
      if (named.length > 1) {
        return { entry, reason: `prénom ambigu (${named.length} membres homonymes)` };
      }
      if (emailMember) return { entry, member: emailMember };
      return { entry, reason: 'aucun membre correspondant' };
    });

    // Plusieurs lignes vers un même membre : départagées en faveur de la ligne dont le prénom correspond.
    const claimed = new Map<ContributionMemberDocument, MatchResult[]>();
    for (const match of matches) {
      if (!match.member) continue;
      claimed.set(match.member, [...(claimed.get(match.member) ?? []), match]);
    }

    const winners = new Map<ContributionMemberDocument, MatchResult>();
    const conflicts: string[] = [];
    for (const [member, list] of claimed) {
      const exact = list.find((match) => normalize(match.entry.firstName) === normalize(member.name));
      const winner = exact ?? list[0];
      winners.set(member, winner);
      for (const other of list) {
        if (other !== winner) {
          conflicts.push(
            `ligne ${other.entry.line} : « ${other.entry.firstName} » → membre ${member.email} déjà associé à « ${winner.entry.firstName} » (${winner.entry.day}/${winner.entry.month})`,
          );
        }
      }
    }

    console.log(`Fichier : ${filePath}`);
    console.log(`Mode : ${apply ? 'APPLICATION' : 'exécution à blanc (ajouter --apply pour écrire)'}`);
    console.log(`Lignes valides : ${entries.length} · membres : ${activeMembers.length} actif(s)\n`);

    for (const message of parseErrors) console.log(`  [erreur]   ${message}`);
    for (const message of conflicts) console.log(`  [conflit]  ${message}`);

    let updated = 0;
    let unchanged = 0;
    for (const member of activeMembers) {
      const winner = winners.get(member);
      if (!winner) continue;
      const { entry } = winner;
      const same = member.birthDay === entry.day && member.birthMonth === entry.month;
      if (same) {
        unchanged += 1;
        console.log(`  [inchangé] ${member.name} (${member.email}) : ${entry.day}/${entry.month}`);
        continue;
      }
      if (apply) {
        await members
          .updateOne({ _id: member._id }, { $set: { birthDay: entry.day, birthMonth: entry.month } })
          .exec();
      }
      updated += 1;
      const note =
        normalize(entry.firstName) !== normalize(member.name)
          ? ` (ligne « ${entry.firstName} »)`
          : '';
      console.log(
        `  [${apply ? 'mis à jour' : 'à écrire'}] ${member.name} (${member.email}) : ${entry.day}/${entry.month}${note}`,
      );
    }

    const unmatched = matches.filter((match) => !match.member);
    for (const match of unmatched) {
      console.log(`  [introuvable] ligne ${match.entry.line} : ${match.entry.firstName} (${match.reason})`);
    }

    console.log(
      `\nBilan : ${updated} à mettre à jour, ${unchanged} inchangés, ${unmatched.length} introuvable(s), ${conflicts.length} conflit(s), ${parseErrors.length} erreur(s) de format.`,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
