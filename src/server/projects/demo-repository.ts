import "server-only";
import { MemoryScenarioStore, type Project, type ScenarioRecord } from "@/domain/projects";
import { ReadOnlyStorageError, type ProjectRepository } from "./repository";

const readOnly = async (): Promise<never> => {
  throw new ReadOnlyStorageError();
};

/** Application publiée sans base de données : un seul projet, en lecture seule. */
export class DemoProjectRepository implements ProjectRepository {
  private readonly store: MemoryScenarioStore;
  constructor(
    private readonly demo: Project,
    scenarios: ScenarioRecord[],
  ) {
    this.store = new MemoryScenarioStore(scenarios);
  }

  async list() {
    return [this.demo];
  }
  async get(id: string) {
    return id === this.demo.id ? this.demo : null;
  }
  async scenarios() {
    return this.store.scenarios();
  }
  async history(projectId: string, scenarioId: string) {
    return this.store.history(projectId, scenarioId);
  }
  async getRevision(projectId: string, scenarioId: string, revisionId: string) {
    return this.store.getRevision(projectId, scenarioId, revisionId);
  }
  create = readOnly;
  delete = readOnly;
  setCommune = readOnly;
  setDetails = readOnly;
  addRevision = readOnly;
  moveTo = readOnly;
  createScenarios = readOnly;
  renameScenario = readOnly;
  deleteScenario = readOnly;
  setMainScenario = readOnly;
  async getConversation() {
    return [];
  }
  async saveConversation() {}
  async markOpened() {}
  async seedDemo() {}
  async ownDemos() {
    return [];
  }
}
