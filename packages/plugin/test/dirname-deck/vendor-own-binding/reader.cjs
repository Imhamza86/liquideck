/** CommonJS declaring both names itself, by destructuring and as a later declarator. */
const { __dirname } = { __dirname: "own-dirname" };
let base = "x", __filename = "own-filename";
module.exports = { value: [__dirname, __filename, base].join(",") };
