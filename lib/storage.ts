/** Where LumeCMS reads and writes the files */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Fs, FsEntry } from "@lumeland/cms/storage/fs.ts";
import type { Data, EntrySource } from "@lumeland/cms/types.ts";
import { places, type Folder } from "./content.ts";

/** The method of LumeCMS 1.1 to delete files fails in recent versions of Node */
export class Files extends Fs {
  override directory(path: string): Files {
    const directory = new Files({ root: join(this.root, this.path), path });
    directory.events = this.events;
    return directory;
  }

  override async delete(name: string): Promise<void> {
    const source = this.source(name);
    await rm(source.src);
    await this.dispatchEvent({ type: "delete", source });
  }
}

/** The public and private files of a folder, in the same collection */
export class ContentStorage extends Fs {
  readonly private: Files;
  readonly public: Files;

  constructor(src: string, folder: Folder) {
    super({ root: src, path: `${folder}/*.yml` });
    [this.private, this.public] = places(folder).map((dir) => {
      const place = new Files({ root: src, path: `${dir}/*.yml` });
      place.events = this.events;
      return place;
    });
  }

  /** New files are public until their data is written */
  place(name: string): Files {
    return existsSync(this.private.source(name).src) ? this.private : this.public;
  }

  override async *[Symbol.asyncIterator](): AsyncGenerator<EntrySource> {
    for (const place of [this.private, this.public]) {
      if (existsSync(`${place.root}/${place.path}`)) {
        for await (const source of place) {
          if (this.place(source.name) === place) {
            yield source;
          }
        }
      }
    }
  }

  override source(name: string): EntrySource {
    return this.place(name).source(name);
  }

  override get(name: string): ContentEntry {
    return new ContentEntry(name, this);
  }

  override delete(name: string): Promise<void> {
    return this.place(name).delete(name);
  }

  override async rename(name: string, newName: string): Promise<void> {
    // By default it would be overwritten
    if (existsSync(this.source(newName).src)) {
      throw new Error(`There is already a file with the name "${newName}"`);
    }
    await this.place(name).rename(name, newName);
  }
}

/** The form has a `private` checkbox. It isn't stored: it's the folder of the file */
class ContentEntry extends FsEntry {
  #name: string;
  #storage: ContentStorage;

  constructor(name: string, storage: ContentStorage) {
    super(storage.source(name), storage);
    this.#name = name;
    this.#storage = storage;
  }

  override async readData(): Promise<Data> {
    const { private: _, ...data } = (await super.readData()) ?? {};
    return this.#storage.place(this.#name) === this.#storage.private ? { ...data, private: true } : data;
  }

  override async writeData({ private: isPrivate, ...data }: Data): Promise<void> {
    const current = this.#storage.place(this.#name);
    const target = isPrivate ? this.#storage.private : this.#storage.public;

    this.source = target.source(this.#name);
    await super.writeData(data);

    if (current !== target && existsSync(current.source(this.#name).src)) {
      await current.delete(this.#name);
    }
  }
}
