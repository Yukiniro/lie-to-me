const fs = require("node:fs/promises");
const path = require("node:path");

const valid = (id) => /^\d{13}$/.test(id);

function createRecordings(storage, shell) {
  const videoPath = (id) => path.join(storage, id + ".webm");
  const jsonPath = (id) => path.join(storage, id + ".json");
  let record = null;

  return {
    videoPath,
    isRecording: () => record !== null,

    async begin() {
      if (record) throw Error("正在录制");
      await fs.mkdir(storage, { recursive: true });
      const id = String(Date.now());
      record = { id, file: await fs.open(videoPath(id), "wx") };
      return id;
    },

    async write(chunk) {
      if (!record || !(chunk instanceof ArrayBuffer)) throw Error("无有效录像");
      await record.file.writeFile(new Uint8Array(chunk));
    },

    async finish(data) {
      if (data.id !== record?.id) throw Error("录像编号不匹配");
      await record.file.close();
      record = null;
      await fs.writeFile(jsonPath(data.id), JSON.stringify(data));
    },

    async history() {
      await fs.mkdir(storage, { recursive: true });
      const files = await fs.readdir(storage);
      const sessions = files.filter((file) => /^\d{13}\.json$/.test(file));
      const list = [];
      for (const file of sessions.sort().reverse()) {
        try {
          const data = JSON.parse(await fs.readFile(path.join(storage, file), "utf8"));
          if (valid(data.id) && files.includes(data.id + ".webm") && data.turns?.length)
            list.push(data);
        } catch {}
      }
      return list;
    },

    reveal(id) {
      if (valid(id)) shell.showItemInFolder(videoPath(id));
    },

    async remove(id) {
      if (!valid(id) || record?.id === id) throw Error("无效记录");
      await shell.trashItem(videoPath(id));
      await shell.trashItem(jsonPath(id));
    },

    async summary(id, summary) {
      if (!valid(id)) throw Error("无效记录");
      const file = jsonPath(id);
      const data = JSON.parse(await fs.readFile(file, "utf8"));
      await fs.writeFile(file, JSON.stringify({ ...data, summary }));
    },
  };
}

module.exports = { createRecordings };
