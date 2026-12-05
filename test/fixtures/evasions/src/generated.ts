// Evasion 3: a library generates the fake data.
import { faker } from '@faker-js/faker';
export const users = Array.from({ length: 10 }, () => ({ name: faker.person.fullName() }));
