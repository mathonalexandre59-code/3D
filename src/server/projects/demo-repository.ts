import "server-only";
import { toInfo, type Project } from "@/domain/projects";
import { ReadOnlyStorageError, type ProjectRepository, type SaveResult } from "./repository";

/** Application publiée sans base de données : un seul projet, en lecture seule. */
export class DemoProjectRepository implements ProjectRepository {
  constructor(private readonly demo: Project) {}

  async list() {
    return [this.demo];
  }
  async get(id: string) {
    return id === this.demo.id ? this.demo : null;
  }
  async create(): Promise<string> {
    throw new ReadOnlyStorageError();
  }
  async delete(): Promise<boolean> {
    throw new ReadOnlyStorageError();
  }
  async addRevision(): Promise<SaveResult> {
    throw new ReadOnlyStorageError();
  }
  async moveTo(): Promise<SaveResult> {
    throw new ReadOnlyStorageError();
  }
  async history() {
    return [toInfo(this.demo.mainScenario.revision)];
  }
  async getRevision() {
    return this.demo.mainScenario.revision;
  }
  async getConversation() {
    return [];
  }
  async saveConversation() {}
  async markOpened() {}
  async seedDemo() {}
}
