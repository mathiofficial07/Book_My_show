const mysql = require("mysql2");

module.exports = mysql.createPool({
  host: "localhost",
  user: "root",
  password: "YOUR_PASSWORD",
  database: "bookmyshow"
});
