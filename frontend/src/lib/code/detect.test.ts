import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { describe, expect, it } from "vitest";
import { detectCode, detectLanguage, fenced, tidyCode } from "./detect";

const SAMPLES: [string, string][] = [
  ["python", "def greet(name):\n    print(f\"Hello {name}\")\n\ngreet('x')"],
  ["python", "import pandas as pd\n\ndf = pd.read_csv('a.csv')\nprint(df.head())"],
  ["python", "for i in range(10):\n    if i % 2 == 0:\n        print(i)"],
  ["python", "class Dog(Animal):\n    def __init__(self, name):\n        self.name = name"],
  ["python", "cur.execute('SELECT * FROM users WHERE id = 1')\nrows = cur.fetchall()\nfor row in rows:\n    print(row)"],
  ["csharp", "using System;\n\nclass Program\n{\n    static void Main()\n    {\n        Console.WriteLine(\"Hi\");\n    }\n}"],
  ["csharp", "public class User\n{\n    public int Id { get; set; }\n    public string Name { get; set; }\n}"],
  ["csharp", "var users = await db.Users.Where(u => u.Active).ToListAsync();\nforeach (var user in users)\n{\n    Log(user.Name);\n}"],
  ["csharp", "public async Task<User> GetAsync(int id)\n{\n    var sql = \"SELECT * FROM Users WHERE Id = @id\";\n    return await db.QueryAsync(sql);\n}"],
  ["sql", "SELECT u.name, COUNT(*)\nFROM users u\nJOIN orders o ON o.user_id = u.id\nWHERE u.active = 1\nGROUP BY u.name;"],
  ["sql", "select * from users\nwhere name like '%a%'\norder by name desc"],
  ["sql", "CREATE TABLE users (\n  id INT PRIMARY KEY,\n  name VARCHAR(50) NOT NULL\n);"],
  ["sql", "SELECT * FROM users WHERE id = 1;"],
  ["sql", "UPDATE users SET name = 'x' WHERE id = 2;"],
  ["javascript", "const a = [1, 2];\na.forEach((x) => console.log(x));"],
  ["javascript", "async function load() {\n  const res = await fetch('/api');\n  return res.json();\n}"],
  ["typescript", "interface User {\n  id: number;\n  name: string;\n}\nconst u: User = { id: 1, name: 'x' };"],
  ["java", "public class Main {\n  public static void main(String[] args) {\n    System.out.println(\"Hi\");\n  }\n}"],
  ["cpp", "#include <iostream>\nusing namespace std;\nint main() {\n  cout << \"Hi\";\n}"],
  ["c", "#include <stdio.h>\nint main() {\n  printf(\"Hi\");\n  return 0;\n}"],
  ["go", "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"Hi\")\n}"],
  ["rust", "fn main() {\n    let mut x = 5;\n    println!(\"{}\", x);\n}"],
  ["php", "<?php\n$name = 'x';\necho $name;"],
  ["ruby", "def hi(name)\n  puts \"Hi #{name}\"\nend\n\nhi 'x'"],
  ["kotlin", "fun main() {\n    val x = 5\n    println(x)\n}"],
  ["swift", "import SwiftUI\n\nstruct A: View {\n  var body: some View {\n    Text(\"Hi\")\n  }\n}"],
  ["bash", "sudo apt update\nsudo apt install -y nginx\ncd /etc/nginx"],
  ["powershell", "$files = Get-ChildItem -Recurse\n$files | Where-Object { $_.Length -gt 5 }"],
  ["html", "<div class=\"a\">\n  <p>Hello</p>\n</div>"],
  ["xml", "<?xml version=\"1.0\"?>\n<note>\n  <to>x</to>\n</note>"],
  ["css", ".card {\n  color: red;\n  padding: 4px;\n}"],
  ["json", "{\n  \"a\": 1,\n  \"b\": [true]\n}"],
  ["yaml", "services:\n  web:\n    image: nginx\n    ports:\n      - 80:80\n  db:\n    image: postgres"],
  ["dockerfile", "FROM node:22\nWORKDIR /app\nCOPY . .\nRUN npm install"],
];

describe("code", () => {
  it.each(SAMPLES)("%s is recognised (%#)", (id, code) => expect(detectCode(code)?.id).toBe(id));

  it("has colours for every language that can be found", () => {
    for (const id of new Set(SAMPLES.map(([id]) => id))) expect(LanguageDescription.matchLanguageName(languages, id, true), id).toBeTruthy();
  });
});

describe("normal text is not taken for code", () => {
  it.each([
    "Select the items from the list\nwhere you want to have them, and update them later.",
    "Meeting notes\n\nWe talked about the class for new people.\nImport the data before Friday; then print it.",
    "Name: Sara\nAge: 30\nCity: Cairo",
    "Shopping:\n- milk\n- bread: brown\n- eggs",
    "Shopping:\n  - food: milk\n  - other: soap",
    "# Title\n\nSome text with a [link](https://example.com).\n\n## Part\n\n- one\n- two",
    "## Install\n\n```bash\nsudo apt install x\n```",
    "https://example.com/a?b=c&d=e\nhttps://example.com/b",
    "Dear team,\n\nfor the next week (from Monday):\nplease return the keys; thank you.\n\nBest regards",
    "اليوم عندنا اجتماع\nمع الفريق (الساعة 5)؛ شكرا",
    "Use git to share your work. Run npm install to get started with it.",
    "1. Get up\n2. From home to work\n3. Order by phone",
    "Total = 5\nRest = 3",
    "[1, 2]",
    "",
  ])("%#", (text) => expect(detectCode(text)).toBeNull());
});

it("a hint is enough where the text is known to be code", () => {
  expect(detectLanguage("print(x)\nx = 1")?.id).toBe("python");
  expect(detectLanguage("hello there")).toBeNull();
});

it("tidies the indentation", () => {
  expect(tidyCode("\n    if x:\r\n        y()\n\n    z()\n\n")).toBe("if x:\n    y()\n\nz()");
  expect(tidyCode("a:\n\tb")).toBe("a:\n\tb");
});

it("uses a longer fence around a fence", () => {
  expect(fenced("x", "sql")).toBe("```sql\nx\n```");
  expect(fenced("```\nx\n```")).toBe("````\n```\nx\n```\n````");
});
