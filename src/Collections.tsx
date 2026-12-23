import { useState } from "react";
import { Bookmark, Check, FolderPlus, Pencil, Trash2, X } from "lucide-react";
import { useStore } from "./store";
import type { Collection } from "./collectionData";

export function CollectionEditor({
  collections,
  id,
  update,
  active,
  select,
}: {
  collections: Collection[];
  id?: string;
  update: (next: Collection[]) => void;
  active?: string;
  select?: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [lastDeleted, setLastDeleted] = useState<{
    collection: Collection;
    index: number;
  } | null>(null);
  const saved = useStore((s) => s.saved);
  const act = useStore((s) => s.act);
  function saveCard() {
    if (id && !saved.includes(id)) act("card_saved", id);
  }
  const duplicate = (title: string, except?: string) =>
    collections.some((c) => c.name === title && c.name !== except);
  function beginRename(collection: Collection) {
    setEditing(collection.name);
    setDraft(collection.name);
  }
  function commitRename(oldName: string) {
    const title = draft.trim();
    if (!title || (title !== oldName && duplicate(title))) return;
    if (title !== oldName) {
      update(
        collections.map((c) => (c.name === oldName ? { ...c, name: title } : c)),
      );
      if (active === oldName) select?.(title);
    }
    setEditing(null);
  }
  function remove(name: string) {
    const index = collections.findIndex((collection) => collection.name === name);
    if (index >= 0)
      setLastDeleted({ collection: collections[index], index });
    update(collections.filter((collection) => collection.name !== name));
    if (active === name) select?.("");
    if (editing === name) setEditing(null);
  }
  function undoDelete() {
    if (!lastDeleted) return;
    const next = [...collections];
    const title = lastDeleted.collection.name;
    const safeName = collections.some((c) => c.name === title)
      ? title + " (восстановлена)"
      : title;
    next.splice(
      Math.min(lastDeleted.index, next.length),
      0,
      { ...lastDeleted.collection, name: safeName },
    );
    update(next);
    if (active === title) select?.(safeName);
    setLastDeleted(null);
  }
  return (
    <>
      <h2>{id ? "В какую коллекцию?" : "Коллекции"}</h2>
      {lastDeleted && (
        <div className="collection-undo" role="status">
          Коллекция «{lastDeleted.collection.name}» удалена.
          <button type="button" className="pill" onClick={undoDelete}>
            Вернуть
          </button>
        </div>
      )}
      {collections.map((c) => (
        <div className="collection-row" key={c.name}>
          {editing === c.name ? (
            <>
              <input
                className="name"
                aria-label={"Новое название коллекции " + c.name}
                value={draft}
                maxLength={70}
                autoFocus
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRename(c.name);
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setEditing(null);
                  }
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={"Сохранить название " + c.name}
                disabled={!draft.trim() || duplicate(draft.trim(), c.name)}
                onClick={() => commitRename(c.name)}
              >
                <Check size={16} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={"Отменить переименование " + c.name}
                onClick={() => setEditing(null)}
              >
                <X size={16} />
              </button>
            </>
          ) : (
            <>
              {id ? (
                <label className="toggle collection-check">
                  <input
                    type="checkbox"
                    checked={c.ids.includes(id)}
                    onChange={() => {
                      const adding = !c.ids.includes(id);
                      if (adding) saveCard();
                      update(
                        collections.map((item) =>
                          item === c
                            ? {
                                ...c,
                                ids: adding
                                  ? [...c.ids, id]
                                  : c.ids.filter((x) => x !== id),
                              }
                            : item,
                        ),
                      );
                    }}
                  />
                  {c.name}
                </label>
              ) : (
                <span className="collection-name">{c.name}</span>
              )}
              <div className="collection-actions">
                <button
                  type="button"
                  className="icon-button"
                  aria-label={"Переименовать " + c.name}
                  title="Переименовать"
                  onClick={() => beginRename(c)}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={"Удалить " + c.name}
                  title="Удалить"
                  onClick={() => remove(c.name)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const title = name.trim();
          if (!title || collections.some((c) => c.name === title)) return;
          saveCard();
          update([...collections, { name: title, ids: id ? [id] : [] }]);
          setName("");
        }}
      >
        <label>
          <span className="read-more">
            <FolderPlus size={18} />
            Новая коллекция
          </span>
          <input
            className="name"
            placeholder="Название коллекции"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={70}
            required
          />
        </label>
        <button
          className="pill"
          disabled={!name.trim() || collections.some((c) => c.name === name.trim())}
        >
          <Bookmark size={14} />
          Создать
        </button>
      </form>
    </>
  );
}
