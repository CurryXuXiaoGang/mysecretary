// 用户选的「记到哪个文件夹」：存在这条账号连接上，断开、卸载、注销时跟着那一行一起没
import type { DataSource } from 'typeorm';
import type { NoteFolder } from './note-backend';

export interface FolderStore {
  get(userId: string, pluginId: string): Promise<NoteFolder | null>;
  set(userId: string, pluginId: string, folder: NoteFolder): Promise<void>;
  clear(userId: string, pluginId: string): Promise<void>;
}

export class ConnectionFolderStore implements FolderStore {
  constructor(private readonly ds: DataSource) {}

  async get(userId: string, pluginId: string): Promise<NoteFolder | null> {
    const rows: Array<{ folder_id: string | null; folder_name: string | null }> = await this.ds.query(
      'SELECT folder_id, folder_name FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
    return rows[0]?.folder_id ? { id: rows[0].folder_id, name: rows[0].folder_name ?? '' } : null;
  }

  async set(userId: string, pluginId: string, folder: NoteFolder): Promise<void> {
    await this.write(userId, pluginId, folder.id, folder.name);
  }

  async clear(userId: string, pluginId: string): Promise<void> {
    await this.write(userId, pluginId, null, null);
  }

  private async write(userId: string, pluginId: string, id: string | null, name: string | null): Promise<void> {
    await this.ds.query(
      'UPDATE plugin_connections SET folder_id = $3, folder_name = $4, updated_at = now() WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId, id, name],
    );
  }
}
