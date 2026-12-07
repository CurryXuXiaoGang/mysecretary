import { DataSource, DataSourceOptions } from 'typeorm';

type Entities = NonNullable<DataSourceOptions['entities']>;

const withDatabase = (baseUrl: string, name: string): string => {
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  return url.toString();
};

// 每个测试文件各建一个独立的临时库（测试文件是并行跑的，共用一个库会互相删表）。
// TEST_DATABASE_URL 只用来提供主机和账号，库名必须以 _test 结尾；连不上返回 null，调用方据此跳过。
export async function createTestDataSource(entities: Entities): Promise<DataSource | null> {
  const baseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://localhost:5432/mysecretary_test';
  const baseName = new URL(baseUrl).pathname.slice(1);
  if (!baseName.endsWith('_test')) {
    throw new Error(`TEST_DATABASE_URL 的库名必须以 _test 结尾，当前是 "${baseName}"`);
  }
  const dbName = `${baseName.replace(/_test$/, '')}_${process.pid}_${Math.random().toString(36).slice(2, 8)}_test`;

  try {
    const admin = new DataSource({ type: 'postgres', url: withDatabase(baseUrl, 'postgres') });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${dbName}"`);
    await admin.destroy();

    const dataSource = new DataSource({
      type: 'postgres',
      url: withDatabase(baseUrl, dbName),
      entities,
      synchronize: true,
    });
    await dataSource.initialize();
    return dataSource;
  } catch (err) {
    console.warn(`[test-db] 无法准备测试库（${baseUrl}），依赖数据库的测试将被跳过：${(err as Error).message}`);
    return null;
  }
}

export async function destroyTestDataSource(dataSource: DataSource | null): Promise<void> {
  if (!dataSource) return;
  const dbName = new URL(String((dataSource.options as { url?: string }).url)).pathname.slice(1);
  const baseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://localhost:5432/mysecretary_test';
  await dataSource.destroy();

  if (!dbName.endsWith('_test')) return; // 防御：只删我们自己建的临时库
  const admin = new DataSource({ type: 'postgres', url: withDatabase(baseUrl, 'postgres') });
  await admin.initialize();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.destroy();
}
