import type { OfficeRoom } from "./OfficeRoom.ts";

/** Open offices by workspace. Each one runs once, in this process, and the API reaches it through here. */
export class Directory {
  #rooms = new Map<string, OfficeRoom>();

  add(id: string, room: OfficeRoom) {
    if (this.#rooms.has(id)) throw new Error("This office is already open");
    this.#rooms.set(id, room);
  }
  remove(id: string, room: OfficeRoom) {
    if (this.#rooms.get(id) === room) this.#rooms.delete(id);
  }
  get = (id: string) => this.#rooms.get(id);
}
