import { graphql } from "@octokit/graphql";
import { config } from "dotenv";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "node:url";

config();

const USERNAME = "abhinaytharu";

const query = `
  query userInfo($login: String!) {
    user(login: $login) {
      name
      login
      contributionsCollection {
        totalCommitContributions
        restrictedContributionsCount
      }
      repositoriesContributedTo(first: 1, contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) {
        totalCount
      }
      pullRequests(first: 1) {
        totalCount
      }
      issues(first: 1) {
        totalCount
      }
      followers {
        totalCount
      }
      repositories(first: 100, ownerAffiliations: OWNER, orderBy: {direction: DESC, field: STARGAZERS}, isFork: false) {
        totalCount
        nodes {
          name
          stargazers {
            totalCount
          }
          languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
            edges {
              size
              node {
                color
                name
              }
            }
          }
        }
      }
    }
  }
`;

async function fetchStats() {
    console.log(`Fetching stats for ${USERNAME}...`);
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;

    if (!token) {
        console.error("Error: GH_TOKEN or GITHUB_TOKEN is not defined in environment variables.");
        process.exit(1);
    }

    const ghql = graphql.defaults({
        headers: {
            authorization: `token ${token}`,
        },
    });

    try {
        const data = await ghql(query, { login: USERNAME });
        return data.user;
    } catch (error) {
        console.error("Error fetching data from GitHub API:", error);
        process.exit(1);
    }
}

function processStats(user) {
    const stats = {
        name: user.name || user.login,
        totalRepos: user.repositories.totalCount,
        totalCommits: user.contributionsCollection.totalCommitContributions + user.contributionsCollection.restrictedContributionsCount,
        totalStars: user.repositories.nodes.reduce((acc, repo) => acc + repo.stargazers.totalCount, 0),
        totalFollowers: user.followers.totalCount,
        totalPRs: user.pullRequests.totalCount,
        totalIssues: user.issues.totalCount,
        languages: {},
    };

    // Process Languages
    let totalSize = 0;
    user.repositories.nodes.forEach((repo) => {
        repo.languages.edges.forEach((edge) => {
            const { size, node } = edge;
            const { name, color } = node;
            if (!stats.languages[name]) {
                stats.languages[name] = { size: 0, color };
            }
            stats.languages[name].size += size;
            totalSize += size;
        });
    });

    // Calculate percentages
    const languagesArray = Object.entries(stats.languages)
        .map(([name, data]) => ({
            name,
            color: data.color,
            percentage: (data.size / totalSize) * 100,
        }))
        .sort((a, b) => b.percentage - a.percentage)
        .slice(0, 6); // Top 6 languages

    stats.topLanguages = languagesArray;
    return stats;
}

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

export function generateStatsSVG(stats) {
    const width = 844;
    const height = 138;
    const metrics = [
        { label: "REPOS", value: stats.totalRepos, color: "#B58CFF" },
        { label: "STARS", value: stats.totalStars, color: "#60A5FA" },
        { label: "COMMITS", value: stats.totalCommits, color: "#F5A623" },
    ];
    const metricItems = metrics.map((metric, index) => {
        const x = (width / metrics.length) * (index + 0.5);
        return `
      <text x="${x}" y="70" class="metric-value" fill="${metric.color}">${Number(metric.value).toLocaleString("en-US")}</text>
      <text x="${x}" y="91" class="metric-label">${metric.label}</text>`;
    }).join("").trim();

    return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="stats-title">
      <title id="stats-title">GitHub repositories, stars, and commits</title>
      <defs>
        <clipPath id="stats-clip"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" /></clipPath>
        <radialGradient id="stats-purple"><stop stop-color="#7217FF" stop-opacity=".55" /><stop offset="1" stop-color="#7217FF" stop-opacity="0" /></radialGradient>
        <radialGradient id="stats-blue"><stop stop-color="#006EFF" stop-opacity=".55" /><stop offset="1" stop-color="#006EFF" stop-opacity="0" /></radialGradient>
      </defs>
      <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" fill="#08080D" stroke="#2A1745" />
      <g clip-path="url(#stats-clip)">
        <ellipse cx="90" cy="145" rx="200" ry="88" fill="url(#stats-purple)" />
        <ellipse cx="430" cy="150" rx="190" ry="90" fill="url(#stats-blue)" />
        <ellipse cx="790" cy="145" rx="180" ry="85" fill="url(#stats-purple)" />
      </g>
      <path d="M281.5 29v78M562.5 29v78" stroke="#1C1A24" />
      <g text-anchor="middle" font-family="Segoe UI, Ubuntu, sans-serif">
        <style>
          .metric-value { font-size: 30px; font-weight: 700; }
          .metric-label { fill: #696477; font-size: 11px; font-weight: 700; letter-spacing: 2px; }
        </style>
        ${metricItems}
      </g>
    </svg>
  `;
}

export function generateLanguageSVG(stats) {
    const width = 844;
    const chipStartX = 135;
    const chipMaxX = width - 28;
    let x = chipStartX;
    let row = 0;
    let langItems = "";

    stats.topLanguages.slice(0, 6).forEach((lang) => {
        const name = escapeXml(lang.name);
        const chipWidth = Math.max(56, lang.name.length * 8 + 24);

        if (x + chipWidth > chipMaxX) {
            x = chipStartX;
            row += 1;
        }

        const y = 43 + row * 39;
        langItems += `
      <g>
        <rect x="${x}" y="${y}" width="${chipWidth}" height="28" rx="6" fill="#11111A" stroke="#382653" />
        <text x="${x + chipWidth / 2}" y="${y + 18}" class="lang-name" text-anchor="middle">${name}</text>
      </g>`;
        x += chipWidth + 10;
    });

    if (langItems === "") {
        langItems = `<text x="${chipStartX}" y="72" class="empty-state">No language data available</text>`;
    }
    langItems = langItems.trim();

    const height = Math.max(160, 82 + (row + 1) * 39);

    return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="languages-title">
      <title id="languages-title">Most used programming languages</title>
      <defs>
        <clipPath id="languages-clip"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" /></clipPath>
        <radialGradient id="languages-purple"><stop stop-color="#7217FF" stop-opacity=".48" /><stop offset="1" stop-color="#7217FF" stop-opacity="0" /></radialGradient>
        <radialGradient id="languages-blue"><stop stop-color="#006EFF" stop-opacity=".4" /><stop offset="1" stop-color="#006EFF" stop-opacity="0" /></radialGradient>
      </defs>
      <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" fill="#08080D" stroke="#21163B" />
      <g clip-path="url(#languages-clip)">
        <ellipse cx="210" cy="174" rx="250" ry="105" fill="url(#languages-purple)" />
        <ellipse cx="700" cy="174" rx="210" ry="95" fill="url(#languages-blue)" />
      </g>
      <g font-family="Segoe UI, Ubuntu, sans-serif">
        <style>
          .section-title { fill: #71618D; font-size: 10px; font-weight: 700; letter-spacing: 3px; }
          .category { fill: #9A70FF; font-size: 11px; font-weight: 700; letter-spacing: 1px; }
          .lang-name { fill: #C9C1DA; font-size: 12px; font-weight: 600; }
          .empty-state { fill: #8B8498; font-size: 12px; }
        </style>
        <text x="32" y="29" class="section-title">TECH STACK</text>
        <text x="32" y="60" class="category">LANGUAGES</text>
        ${langItems}
      </g>
    </svg>
  `;
}

async function main() {
    const user = await fetchStats();
    const stats = processStats(user);

    const svgContent = generateStatsSVG(stats);
    const langSvgContent = generateLanguageSVG(stats);

    const generatedDir = path.join(process.cwd(), "generated");
    await fs.mkdir(generatedDir, { recursive: true });

    await fs.writeFile(path.join(generatedDir, "stats.svg"), svgContent);
    await fs.writeFile(path.join(generatedDir, "languages.svg"), langSvgContent);

    console.log("Stats generated successfully!");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
