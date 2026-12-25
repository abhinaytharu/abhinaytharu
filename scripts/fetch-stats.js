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
    const languages = stats.topLanguages
        .slice(0, 6)
        .filter((lang) => Number.isFinite(lang.percentage) && lang.percentage > 0)
        .map((lang) => ({
            name: lang.name,
            color: lang.color || "#9A70FF",
            percentage: Math.min(100, lang.percentage),
        }));
    const percentageTotal = languages.reduce((total, lang) => total + lang.percentage, 0);
    const scale = percentageTotal > 100 ? 100 / percentageTotal : 1;
    const entries = languages.map((lang) => ({
        ...lang,
        percentage: lang.percentage * scale,
    }));
    const remainder = Math.max(0, 100 - entries.reduce((total, lang) => total + lang.percentage, 0));

    if (entries.length > 0 && remainder > 0.05) {
        entries.push({ name: "Other", color: "#514864", percentage: remainder });
    }

    let x = chipStartX;
    let row = 0;
    let langItems = "";

    entries.forEach((lang) => {
        const name = escapeXml(lang.name);
        const percentage = lang.percentage.toFixed(1);
        const chipWidth = Math.max(84, `${lang.name} ${percentage}%`.length * 7 + 42);

        if (x + chipWidth > chipMaxX) {
            x = chipStartX;
            row += 1;
        }

        const y = 43 + row * 39;
        langItems += `
      <g>
        <rect x="${x}" y="${y}" width="${chipWidth}" height="28" rx="6" fill="#11111A" stroke="#382653" />
        <circle cx="${x + 12}" cy="${y + 14}" r="4" fill="${escapeXml(lang.color)}" />
        <text x="${x + 22}" y="${y + 18}" class="lang-name">${name} ${percentage}%</text>
      </g>`;
        x += chipWidth + 10;
    });

    if (langItems === "") {
        langItems = `<text x="${chipStartX}" y="72" class="empty-state">No language data available</text>`;
    }
    langItems = langItems.trim();

    const hasLanguages = entries.length > 0;
    const height = Math.max(190, 82 + Math.min(entries.length, 4) * 27 + 12);
    const chartX = 88;
    const chartY = 124;
    const chartRadius = 45;
    const legendX = [178, 500];
    let angle = -90;
    const pieSegments = entries.map((lang) => {
        const startAngle = angle;
        const angleSize = lang.percentage * 3.6;
        angle += angleSize;

        if (angleSize >= 359.99) {
            return `<circle cx="${chartX}" cy="${chartY}" r="${chartRadius}" fill="${escapeXml(lang.color)}" />`;
        }

        const startRadians = startAngle * Math.PI / 180;
        const endRadians = angle * Math.PI / 180;
        const startX = chartX + chartRadius * Math.cos(startRadians);
        const startY = chartY + chartRadius * Math.sin(startRadians);
        const endX = chartX + chartRadius * Math.cos(endRadians);
        const endY = chartY + chartRadius * Math.sin(endRadians);
        const largeArc = angleSize > 180 ? 1 : 0;

        return `<path d="M ${chartX} ${chartY} L ${startX.toFixed(3)} ${startY.toFixed(3)} A ${chartRadius} ${chartRadius} 0 ${largeArc} 1 ${endX.toFixed(3)} ${endY.toFixed(3)} Z" fill="${escapeXml(lang.color)}" stroke="#08080D" stroke-width="1" />`;
    }).join("");
    const legendItems = entries.map((lang, index) => {
        const column = Math.floor(index / 4);
        const legendRow = index % 4;
        const y = 87 + legendRow * 27;
        const columnX = legendX[column];
        return `
        <circle cx="${columnX}" cy="${y - 4}" r="4" fill="${escapeXml(lang.color)}" />
        <text x="${columnX + 12}" y="${y}" class="lang-name">${escapeXml(lang.name)}</text>
        <text x="${columnX + 292}" y="${y}" class="lang-percent" text-anchor="end">${lang.percentage.toFixed(1)}%</text>`;
    }).join("").trim();

    return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="languages-title languages-desc">
      <title id="languages-title">Programming language usage pie chart</title>
      <desc id="languages-desc">A pie chart showing language shares as percentages, with remaining languages grouped as Other.</desc>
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
          .lang-percent { fill: #8B8498; font-size: 12px; }
          .empty-state { fill: #8B8498; font-size: 12px; }
        </style>
        <text x="32" y="29" class="section-title">TECH STACK</text>
        <text x="32" y="60" class="category">LANGUAGES</text>
        ${hasLanguages ? `<circle cx="${chartX}" cy="${chartY}" r="${chartRadius}" fill="#17131F" />
        <g>${pieSegments}</g>
        ${legendItems}` : langItems}
      </g>
    </svg>
  `;
}

export function generateAboutSVG() {
    const width = 844;
    const height = 236;
    const highlights = [
        "Building projects with JavaScript and Node.js",
        "Exploring GitHub Actions and API integrations",
        "Improving my understanding of clean, maintainable code",
        "Open to collaboration on interesting ideas and useful tools",
    ];
    const highlightItems = highlights.map((highlight, index) => {
        const y = 123 + index * 26;
        const color = index % 2 === 0 ? "#9A70FF" : "#60A5FA";
        return `
        <circle cx="39" cy="${y - 4}" r="3" fill="${color}" />
        <text x="53" y="${y}" class="highlight">${escapeXml(highlight)}</text>`;
    }).join("").trim();

    return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="about-title about-desc">
      <title id="about-title">About Abhinay</title>
      <desc id="about-desc">A self-taught developer who enjoys turning ideas into practical solutions and learning by building. Interested in web development, automation, and developer tools.</desc>
      <defs>
        <clipPath id="about-clip"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" /></clipPath>
        <radialGradient id="about-purple"><stop stop-color="#7217FF" stop-opacity=".42" /><stop offset="1" stop-color="#7217FF" stop-opacity="0" /></radialGradient>
        <radialGradient id="about-blue"><stop stop-color="#006EFF" stop-opacity=".32" /><stop offset="1" stop-color="#006EFF" stop-opacity="0" /></radialGradient>
      </defs>
      <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="17" fill="#08080D" stroke="#21163B" />
      <g clip-path="url(#about-clip)">
        <ellipse cx="160" cy="248" rx="260" ry="120" fill="url(#about-purple)" />
        <ellipse cx="710" cy="246" rx="230" ry="115" fill="url(#about-blue)" />
      </g>
      <g font-family="Segoe UI, Ubuntu, sans-serif">
        <style>
          .section-title { fill: #9A70FF; font-size: 11px; font-weight: 700; letter-spacing: 3px; }
          .intro { fill: #D7D2E2; font-size: 14px; }
          .highlight { fill: #A9A3B5; font-size: 12px; }
        </style>
        <text x="32" y="31" class="section-title">ABOUT ME</text>
        <text x="32" y="62" class="intro">I'm a self-taught developer who enjoys turning ideas into practical solutions and learning by building.</text>
        <text x="32" y="84" class="intro">My interests include web development, automation, and developer tools.</text>
        ${highlightItems}
      </g>
    </svg>
  `.trim();
}

async function main() {
    const user = await fetchStats();
    const stats = processStats(user);

    const svgContent = generateStatsSVG(stats);
    const langSvgContent = generateLanguageSVG(stats);
    const aboutSvgContent = generateAboutSVG();

    const generatedDir = path.join(process.cwd(), "generated");
    await fs.mkdir(generatedDir, { recursive: true });

    await fs.writeFile(path.join(generatedDir, "stats.svg"), svgContent);
    await fs.writeFile(path.join(generatedDir, "languages.svg"), langSvgContent);
    await fs.writeFile(path.join(generatedDir, "about.svg"), aboutSvgContent);

    console.log("Stats generated successfully!");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
