/**
 * Fills a LOCAL database with a fictitious Colombian gym for testing/demos.
 *
 *   pnpm seed            -> only on an empty database
 *   pnpm seed --reset    -> deletes ALL data first (asks to type BORRAR)
 *   pnpm seed --reset --yes  -> same, without the confirmation question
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
import { SeedAdminInput, validateSeedAdminInput } from './seed-admin-input';

const RESET_CONFIRMATION_WORD = 'BORRAR';
const MAX_ADMIN_ATTEMPTS = 5;
const TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 120_000 };

class SeedAbortedError extends Error {}

async function askVisible(question: string): Promise<string> {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await prompt.question(question);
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

    const cleanUp = (): void => {
      stdin.removeListener('data', handleKeyPress);
      stdin.setRawMode(false);
      stdin.pause();
    };

    function handleKeyPress(chunk: string): void {
      for (const character of chunk) {
        if (character === '\r' || character === '\n') {
          cleanUp();
          process.stdout.write('\n');
          resolve(typed);
          return;
        }
        if (character === '\u0003') {
          cleanUp();
          process.stdout.write('\n');
          reject(new SeedAbortedError('Cancelado por el usuario.'));
          return;
        }
        if (character === '\u007f' || character === '\b') {
          if (typed.length > 0) {
            typed = typed.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        typed += character;
        process.stdout.write('*');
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

async function countExistingRows(prisma: PrismaClient): Promise<number> {
  const counts = await Promise.all([
    prisma.user.count(),
    prisma.customer.count(),
    prisma.category.count(),
    prisma.product.count(),
    prisma.membershipPlan.count(),
    prisma.cashRegister.count(),
    prisma.sale.count(),
  ]);
  return counts.reduce((sum, count) => sum + count, 0);
}

type TransactionClient = Parameters<
  Parameters<PrismaClient['$transaction']>[0]
>[0];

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
  if (!connectionString) {
    throw new SeedAbortedError(
      'Falta DATABASE_URL en el archivo .env (la dirección de la base de datos).',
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
        `\n⚠ Se BORRARÁ TODA la información actual de la base de datos.\n` +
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
      if (existingRows > 0) await deleteAllData(tx);
      await insertDataset(tx, dataset, {
        id: adminUserId,
        name: administrator.name,
        email: administrator.email,
        passwordHash,
      });
    }, TRANSACTION_OPTIONS);

    printSummary(dataset, administrator);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  if (error instanceof SeedAbortedError) {
    console.error(`\n✗ ${error.message}\n`);
  } else {
    console.error('\n✗ Error inesperado. No se guardó nada (todo o nada).\n');
    console.error(error);
  }
  process.exitCode = 1;
});
