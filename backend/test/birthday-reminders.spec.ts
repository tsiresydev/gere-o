import { Types } from 'mongoose';
import {
  BirthdayReminderService,
  birthdayDateInYear,
  weeklyReminderDate,
} from '../src/birthdays/birthday-reminder.service';
import { BirthdayReminderController } from '../src/birthdays/birthday-reminder.controller';
import { firstWorkingDay } from '../src/contributions/reminder.service';

const buildService = (members: Record<string, unknown>[]) => {
  const stored = new Map<string, Record<string, unknown>>();
  const memberModel = {
    find: jest.fn((query?: { status?: string }) => ({
      exec: async () =>
        query && typeof query.status === 'string'
          ? members.filter((member) => member.status === query.status)
          : members,
    })),
  };
  const logs = {
    collection: { createIndex: jest.fn().mockResolvedValue('idempotencyKey_1') },
    updateOne: jest.fn((filter: { idempotencyKey: string }, update: { $setOnInsert?: Record<string, unknown>; $set?: Record<string, unknown> }) => ({
      exec: async () => {
        const existing = stored.get(filter.idempotencyKey);
        if (update.$setOnInsert && !existing) {
          stored.set(filter.idempotencyKey, { ...update.$setOnInsert, _id: new Types.ObjectId() });
        } else if (update.$set && existing) {
          Object.assign(existing, update.$set);
        }
      },
    })),
    findOne: jest.fn((filter: { idempotencyKey: string }) => ({
      exec: async () => stored.get(filter.idempotencyKey),
    })),
  };
  const notifications = {
    dispatch: jest.fn(async (id: string) => {
      const log = [...stored.values()].find((entry) => String(entry._id) === id);
      if (!log) return { sent: false, skipped: 'Notification introuvable' };
      if (log.status === 'SENT') return { sent: false, skipped: 'Déjà envoyée' };
      log.status = 'SENT';
      return { sent: true };
    }),
  };
  const config = { get: jest.fn(() => '') };
  const service = new BirthdayReminderService(
    memberModel as never,
    logs as never,
    notifications as never,
    config as never,
  );
  return { service, stored, logs, notifications, memberModel };
};

const samuel = {
  _id: new Types.ObjectId(),
  name: 'Samuel',
  email: 'samuel@example.test',
  status: 'ACTIVE',
  birthDay: 6,
  birthMonth: 12,
};
const nico = {
  _id: new Types.ObjectId(),
  name: 'Nico',
  email: 'nico@example.test',
  status: 'ACTIVE',
  birthDay: 16,
  birthMonth: 12,
};
const mahefa = {
  _id: new Types.ObjectId(),
  name: 'Mahefa',
  email: 'mahefa@example.test',
  status: 'ACTIVE',
  birthDay: 5,
  birthMonth: 1,
};

describe('Dates d’anniversaire', () => {
  it('célèbre le 29 février le 28 les années non bissextiles', () => {
    expect(birthdayDateInYear(2028, 2, 29).toISOString().slice(0, 10)).toBe('2028-02-29');
    expect(birthdayDateInYear(2027, 2, 29).toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(birthdayDateInYear(2026, 12, 6).toISOString().slice(0, 10)).toBe('2026-12-06');
  });

  it('reporte le rappel J-7 au premier jour ouvrable suivant', () => {
    // 6 décembre 2026 : J-7 = 29 novembre (dimanche) → lundi 30 novembre.
    const { birthday, reminder } = weeklyReminderDate(2026, 12, 6);
    expect(birthday.toISOString().slice(0, 10)).toBe('2026-12-06');
    expect(reminder.toISOString().slice(0, 10)).toBe('2026-11-30');

    // 1er janvier 2027 : J-7 = 25 décembre (férié) → samedi → lundi 28 décembre.
    expect(weeklyReminderDate(2027, 1, 1).reminder.toISOString().slice(0, 10)).toBe('2026-12-28');

    // Jour déjà ouvrable : pas de décalage.
    expect(weeklyReminderDate(2026, 12, 16).reminder.toISOString().slice(0, 10)).toBe('2026-12-09');
  });
});

describe('Rappels d’anniversaire', () => {
  it('envoie le récapitulatif du mois le premier jour ouvrable à 10 h, sans doublon', async () => {
    const { service, stored, notifications } = buildService([samuel, nico, mahefa]);

    const tooEarly = await service.run(new Date('2026-12-01T06:59:00Z'));
    expect(tooEarly.monthly.sent).toBe(0);
    expect(tooEarly.skipped).toBe('Hors créneau de rappel d’anniversaire');
    expect(stored.size).toBe(0);

    const result = await service.run(new Date('2026-12-01T07:00:00Z'));
    expect(result.monthly).toEqual({ eligible: 2, sent: 1 });
    expect(result.weekly).toEqual({ eligible: 0, sent: 0 });
    expect(result.skipped).toBeNull();

    expect(stored.size).toBe(1);
    const log = [...stored.values()][0];
    expect(log.idempotencyKey).toBe('anniversaire-mensuel:2026-12');
    expect(log.subject).toBe('Anniversaires de Décembre 2026');
    expect(log.html).toContain('<strong>6 Décembre</strong> — Samuel');
    expect(log.html).toContain('<strong>16 Décembre</strong> — Nico');
    expect(log.html).not.toContain('5 Janvier');
    // Les membres fêtés en « À », le reste en copie cachée.
    expect(log.recipients).toEqual({
      to: ['samuel@example.test', 'nico@example.test'],
      cc: [],
      bcc: ['mahefa@example.test'],
    });

    // Deuxième passage dans la même fenêtre : la même notification, pas de doublon.
    const again = await service.run(new Date('2026-12-01T07:20:00Z'));
    expect(again.monthly).toEqual({ eligible: 2, sent: 0 });
    expect(stored.size).toBe(1);
    expect(notifications.dispatch).toHaveBeenCalledTimes(2);
  });

  it('envoie le rappel une semaine avant, décalé au jour ouvrable suivant', async () => {
    const { service, stored } = buildService([samuel, nico, mahefa]);

    // 30 novembre 2026 = J-7 ouvrable du 6 décembre (le 29 était un dimanche).
    const result = await service.run(new Date('2026-11-30T07:00:00Z'));
    expect(result.monthly.sent).toBe(0);
    expect(result.weekly).toEqual({ eligible: 1, sent: 1 });
    expect(stored.size).toBe(1);

    const log = [...stored.values()][0];
    expect(log.idempotencyKey).toBe(`anniversaire-semaine:${samuel._id}:2026`);
    expect(log.eventType).toBe('RAPPEL_ANNIVERSAIRE_SEMAINE');
    expect(log.subject).toBe('Anniversaire de Samuel — 6 décembre');
    expect(log.html).toContain('dans 6 jours');
    // Le membre fêté en « À », tous les autres en copie cachée.
    expect(log.recipients).toEqual({
      to: ['samuel@example.test'],
      cc: [],
      bcc: ['nico@example.test', 'mahefa@example.test'],
    });
  });

  it('fonctionne au passage d’anniversaire entre deux années', async () => {
    const { service, stored } = buildService([mahefa]);

    // Anniversaire du 5 janvier : J-7 = 29 décembre 2026 (année suivante).
    const result = await service.run(new Date('2026-12-29T07:00:00Z'));
    expect(result.weekly).toEqual({ eligible: 1, sent: 1 });
    expect([...stored.keys()][0]).toBe(`anniversaire-semaine:${mahefa._id}:2027`);
    expect(stored.size).toBe(1);
  });

  it('n’envoie rien sans anniversaire dans le mois, et force ignore le créneau', async () => {
    const { service, stored } = buildService([mahefa]);

    // 1er décembre 2026 à 10 h : aucun anniversaire en décembre.
    const none = await service.run(new Date('2026-12-01T07:00:00Z'));
    expect(none.monthly).toEqual({ eligible: 0, sent: 0 });
    expect(none.skipped).toBe('Hors créneau de rappel d’anniversaire');
    expect(stored.size).toBe(0);

    // Forcé hors créneau (15 décembre, ni premier jour ouvrable ni 10 h) : le récap part quand même.
    const forcedService = buildService([samuel]);
    const forced = await forcedService.service.run(new Date('2026-12-15T04:00:00Z'), { force: true });
    expect(forced.monthly).toEqual({ eligible: 1, sent: 1 });
    expect(forcedService.stored.size).toBe(1);
    expect([...forcedService.stored.values()][0].idempotencyKey).toBe('anniversaire-mensuel:2026-12');
  });

  it('ignore les membres désactivés et ceux sans date de naissance', async () => {
    const inactive = { ...nico, _id: new Types.ObjectId(), email: 'inactif@example.test', status: 'INACTIVE' };
    const sansDate = { ...samuel, _id: new Types.ObjectId(), email: 'sansdate@example.test', birthDay: undefined, birthMonth: undefined };
    const { service, stored } = buildService([inactive, sansDate, mahefa]);

    const result = await service.run(new Date('2026-12-01T07:00:00Z'));
    expect(result.monthly.sent).toBe(0);
    expect(stored.size).toBe(0);
  });

  it('refuse un déclencheur non configuré ou sans secret valide', () => {
    const run = jest.fn();
    const secret = 'x'.repeat(32);
    const controller = new BirthdayReminderController({ run } as never, { get: () => secret } as never);
    expect(() => controller.run()).toThrow();
    expect(() => controller.run('Bearer incorrect')).toThrow();
    expect(run).not.toHaveBeenCalled();
    controller.run(`Bearer ${secret}`);
    expect(run).toHaveBeenCalledTimes(1);
    const unconfigured = new BirthdayReminderController({ run } as never, { get: () => '' } as never);
    expect(() => unconfigured.run()).toThrow();
  });

  it('envoie les souhaits le jour même, le fêté en destinataire principal', async () => {
    const { service, stored } = buildService([samuel, nico, mahefa]);

    // 6 décembre 2026 (dimanche) : anniversaire de Samuel — envoi le jour même.
    const result = await service.run(new Date('2026-12-06T07:00:00Z'));
    expect(result.jourJ).toEqual({ eligible: 1, sent: 1 });
    expect(result.monthly.sent).toBe(0);
    expect(result.weekly).toEqual({ eligible: 0, sent: 0 });
    expect(stored.size).toBe(1);

    const log = [...stored.values()][0];
    expect(log.idempotencyKey).toBe(`anniversaire-jour:${samuel._id}:2026`);
    expect(log.eventType).toBe('RAPPEL_ANNIVERSAIRE_JOUR');
    expect(log.subject).toBe('Joyeux anniversaire Samuel !');
    expect(log.html).toContain('joyeux anniversaire');
    expect(log.html).toContain('goûter');
    // Le membre fêté en « À », tous les autres en copie cachée.
    expect(log.recipients).toEqual({
      to: ['samuel@example.test'],
      cc: [],
      bcc: ['nico@example.test', 'mahefa@example.test'],
    });

    // Deuxième passage dans la journée : pas de doublon.
    const again = await service.run(new Date('2026-12-06T07:45:00Z'));
    expect(again.jourJ).toEqual({ eligible: 1, sent: 0 });
    expect(stored.size).toBe(1);
  });

  it('fête le 29 février le 28 les années non bissextiles', async () => {
    const bornLeapDay = {
      _id: new Types.ObjectId(),
      name: 'Bisa',
      email: 'bisa@example.test',
      status: 'ACTIVE',
      birthDay: 29,
      birthMonth: 2,
    };
    const { service, stored } = buildService([bornLeapDay]);

    const result = await service.run(new Date('2027-02-28T07:00:00Z'));
    expect(result.jourJ).toEqual({ eligible: 1, sent: 1 });
    expect([...stored.keys()][0]).toBe(`anniversaire-jour:${bornLeapDay._id}:2027`);
  });

  it('reste cohérent avec le premier jour ouvrable des cotisations', () => {
    expect(firstWorkingDay(2026, 12)).toBe(1);
    expect(firstWorkingDay(2027, 1)).toBe(4);
  });
});
