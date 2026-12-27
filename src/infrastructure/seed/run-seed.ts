/**
 * Fills a LOCAL database with a fictitious Colombian gym for testing/demos.
 *
 *   pnpm seed            -> only on an empty database
 *   pnpm seed --reset    -> deletes ALL data first (asks to type BORRAR)
 *   pnpm seed --reset --yes  -> same, without the confirmation question
 *
 * Only a database on this machine (localhost, 127.0.0.1, ::1) is accepted,
 * even with --yes, unless SEED_ALLOW_REMOTE_DATABASE=true.
 *
 * The administrator (the only person who uses the system) is asked for
 * interactively. For non-interactive runs set SEED_ADMIN_NAME,
 * SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD.
 *
 * Messages are in Spanish because they are shown to the person running it.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import { BcryptPasswordHasher } from '../services/bcrypt-password-hasher.service';
import {
  ColombianGymDataset,
  buildColombianGymDataset,
} from './colombian-gym-dataset';
import { applyPasswordKeystrokes } from './password-keystrokes';
import { SeedAdminInput, validateSeedAdminInput } from './seed-admin-input';
import { prepareDatabaseForSeed } from './seed-database-preparation';
import {
  ALLOW_REMOTE_DATABASE_VARIABLE,
  resolveSeedDatabaseTarget,
} from './seed-database-target';
import {
  SeedAbortedError,
  USER_CANCELLED_MESSAGE,
  describeSeedFailure,
  toSeedAbortedErrorIfPromptAborted,
} from './seed-failure';

const RESET_CONFIRMATION_WORD = 'BORRAR';
const MAX_ADMIN_ATTEMPTS = 5;
const TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 120_000 };

/** Set once the transaction commits: from then on data WAS saved. */
let hasCommitted = false;

async function askVisible(question: string): Promise<string> {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  // Ctrl+C aborts the pending question (AbortError) instead of hanging.
  const cancellation = new AbortController();
  prompt.on('SIGINT', () => cancellation.abort());
  try {
    return await prompt.question(question, { signal: cancellation.signal });
  } catch (error: unknown) {
    throw toSeedAbortedErrorIfPromptAborted(error);
  } finally {
    prompt.close();
  }
}

/** Reads a password showing `*` instead of the characters typed. */
function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  return new Promise((resolve, reject) => {
    let typed = '';
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let pendingEscape = '';

    const cleanUp = (): void => {
      stdin.removeListener('data', handleKeyPress);
      stdin.setRawMode(false);
      stdin.pause();
    };

    function handleKeyPress(chunk: string): void {
      const previousLength = Array.from(typed).length;
      const keystrokes = applyPasswordKeystrokes(typed, chunk, pendingEscape);
      typed = keystrokes.value;
      pendingEscape = keystrokes.pendingEscape;

      const currentLength = Array.from(typed).length;
      if (currentLength > previousLength) {
        process.stdout.write('*'.repeat(currentLength - previousLength));
      } else if (currentLength < previousLength) {
        process.stdout.write('\b \b'.repeat(previousLength - currentLength));
      }

      if (keystrokes.cancelled) {
        cleanUp();
        process.stdout.write('\n');
        reject(new SeedAbortedError(USER_CANCELLED_MESSAGE));
        return;
      }
      if (keystrokes.done) {
        cleanUp();
        process.stdout.write('\n');
        resolve(typed);
      }
    }

    stdin.on('data', handleKeyPress);
  });
}

async function askAdministrator(): Promise<SeedAdminInput> {
  const fromEnvironment = {
    name: process.env.SEED_ADMIN_NAME,
    email: process.env.SEED_ADMIN_EMAIL,
    password: process.env.SEED_ADMIN_PASSWORD,
  };
  if (
    fromEnvironment.name &&
    fromEnvironment.email &&
    fromEnvironment.password
  ) {
    const result = validateSeedAdminInput({
      ...fromEnvironment,
      passwordConfirmation: fromEnvironment.password,
    });
    if (result.isFailure()) {
      throw new SeedAbortedError(
        `Datos del administrador no válidos: ${result.getError().message}`,
      );
    }
    return result.getValue();
  }

  if (!process.stdin.isTTY) {
    throw new SeedAbortedError(
      'No hay una terminal para preguntar los datos del administrador. ' +
        'Define SEED_ADMIN_NAME, SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD.',
    );
  }

  console.log('\nDatos del ADMINISTRADOR (la persona que entrará al sistema):');
  console.log(
    'La contraseña necesita 8 caracteres o más, una mayúscula, un número y un símbolo (ej. @ # $).\n',
  );

  for (let attempt = 1; attempt <= MAX_ADMIN_ATTEMPTS; attempt += 1) {
    const result = validateSeedAdminInput({
      name: await askVisible('Nombre completo: '),
      email: await askVisible('Correo (con este inicia sesión): '),
      password: await askHidden('Contraseña: '),
      passwordConfirmation: await askHidden('Repite la contraseña: '),
    });
    if (result.isSuccess()) return result.getValue();
    console.log(`\n  ✗ ${result.getError().message} Intenta de nuevo.\n`);
  }
  throw new SeedAbortedError('Demasiados intentos con datos no válidos.');
}

type TransactionClient = Parameters<
  Parameters<PrismaClient['$transaction']>[0]
>[0];

async function countExistingRows(
  client: PrismaClient | TransactionClient,
): Promise<number> {
  // Sequential on purpose: a transaction client runs one query at a time.
  const counts = [
    await client.user.count(),
    await client.customer.count(),
    await client.category.count(),
    await client.product.count(),
    await client.membershipPlan.count(),
    await client.cashRegister.count(),
    await client.sale.count(),
  ];
  return counts.reduce((sum, count) => sum + count, 0);
}

/** Children before parents so no foreign key blocks the deletion. */
async function deleteAllData(tx: TransactionClient): Promise<void> {
  await tx.inventoryMovement.deleteMany();
  await tx.payment.deleteMany();
  await tx.membership.deleteMany();
  await tx.saleDetail.deleteMany();
  await tx.sale.deleteMany();
  await tx.cashRegister.deleteMany();
  await tx.customer.deleteMany();
  await tx.product.deleteMany();
  await tx.category.deleteMany();
  await tx.membershipPlan.deleteMany();
  await tx.user.deleteMany();
}

async function insertDataset(
  tx: TransactionClient,
  dataset: ColombianGymDataset,
  administrator: {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
  },
): Promise<void> {
  const firstOpening = Math.min(
    ...dataset.cashRegisters.map((register) => register.openedAt.getTime()),
  );
  const adminCreatedAt = new Date(firstOpening - 60 * 60 * 1000);

  await tx.user.create({
    data: {
      ...administrator,
      isActive: true,
      createdAt: adminCreatedAt,
      updatedAt: adminCreatedAt,
    },
  });
  await tx.category.createMany({ data: dataset.categories });
  await tx.product.createMany({ data: dataset.products });
  await tx.membershipPlan.createMany({ data: dataset.membershipPlans });
  await tx.customer.createMany({ data: dataset.customers });
  await tx.cashRegister.createMany({ data: dataset.cashRegisters });
  await tx.sale.createMany({ data: dataset.sales });
  // The next real sale continues after the test ones.
  await tx.saleNumberCounter.upsert({
    where: { id: 1 },
    create: { id: 1, lastNumber: dataset.sales.length },
    update: { lastNumber: dataset.sales.length },
  });
  await tx.saleDetail.createMany({ data: dataset.saleDetails });
  await tx.membership.createMany({ data: dataset.memberships });
  await tx.payment.createMany({ data: dataset.payments });
  await tx.inventoryMovement.createMany({ data: dataset.inventoryMovements });
}

function printSummary(
  dataset: ColombianGymDataset,
  administrator: SeedAdminInput,
): void {
  const count = (status: string): number =>
    dataset.memberships.filter((membership) => membership.status === status)
      .length;
  const lowStock = dataset.products.filter(
    (product) => product.isActive && product.stock <= 5,
  );

  console.log('\n✔ Gimnasio de prueba creado.\n');
  console.log(`  Administrador:        ${administrator.name}`);
  console.log(`  Inicia sesión con:    ${administrator.email}`);
  console.log(`  Clientes:             ${dataset.customers.length}`);
  console.log(`  Membresías activas:   ${count('ACTIVE')}`);
  console.log(`  Membresías vencidas:  ${count('EXPIRED')}`);
  console.log(`  Membresías anuladas:  ${count('CANCELLED')}`);
  console.log(`  Planes:               ${dataset.membershipPlans.length}`);
  console.log(`  Productos:            ${dataset.products.length}`);
  console.log(
    `  Productos por agotarse: ${lowStock.map((product) => product.name).join(', ')}`,
  );
  console.log(
    `  Ventas:               ${dataset.sales.length} (en ${dataset.cashRegisters.length} días de caja; la de hoy queda ABIERTA)`,
  );
  console.log(
    '\n  Todos los datos son ficticios. Los correos de clientes usan example.com.\n',
  );
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new SeedAbortedError(
      'Este script es solo para pruebas: no se ejecuta con NODE_ENV=production.',
    );
  }
  const connectionString = process.env.DATABASE_URL;
  const targetResult = resolveSeedDatabaseTarget(
    connectionString,
    process.env[ALLOW_REMOTE_DATABASE_VARIABLE],
    process.env.PGHOST,
  );
  if (targetResult.isFailure()) {
    throw new SeedAbortedError(targetResult.getError().message);
  }
  const target = targetResult.getValue();
  if (target.isRemote) {
    console.log(
      `\n⚠ ${ALLOW_REMOTE_DATABASE_VARIABLE}=true: se usará ${target.description}, que NO está en este computador.`,
    );
  }

  const argumentsList = process.argv.slice(2);
  const shouldReset = argumentsList.includes('--reset');
  const skipConfirmation = argumentsList.includes('--yes');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const existingRows = await countExistingRows(prisma);
    if (existingRows > 0 && !shouldReset) {
      throw new SeedAbortedError(
        'La base de datos ya tiene información, así que no se tocó nada.\n' +
          '  Si quieres BORRAR TODO y crear el gimnasio de prueba, ejecuta: pnpm seed --reset',
      );
    }
    if (existingRows > 0 && !skipConfirmation) {
      if (!process.stdin.isTTY) {
        throw new SeedAbortedError(
          'Para borrar sin terminal interactiva añade --yes.',
        );
      }
      const answer = await askVisible(
        `\n⚠ Se BORRARÁ TODA la información actual de ${target.description}.\n` +
          `  Escribe ${RESET_CONFIRMATION_WORD} para continuar: `,
      );
      if (answer.trim() !== RESET_CONFIRMATION_WORD) {
        throw new SeedAbortedError('No se confirmó. No se borró nada.');
      }
    }

    const administrator = await askAdministrator();
    const passwordHash = await new BcryptPasswordHasher().hash(
      administrator.password,
    );
    const adminUserId = randomUUID();
    const dataset = buildColombianGymDataset({
      now: new Date(),
      adminUserId,
    });

    console.log('\nGuardando datos...');
    await prisma.$transaction(async (tx) => {
      await prepareDatabaseForSeed({
        rowsAtStart: existingRows,
        countRows: () => countExistingRows(tx),
        deleteAllData: () => deleteAllData(tx),
      });
      await insertDataset(tx, dataset, {
        id: adminUserId,
        name: administrator.name,
        email: administrator.email,
        passwordHash,
      });
    }, TRANSACTION_OPTIONS);
    hasCommitted = true;

    printSummary(dataset, administrator);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const failure = describeSeedFailure(error, hasCommitted);
  console.error(`\n✗ ${failure.message}\n`);
  if (failure.shouldPrintDetails) console.error(error);
  process.exitCode = 1;
});
