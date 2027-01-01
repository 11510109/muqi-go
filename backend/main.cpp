#include <httplib.h>
#include <nlohmann/json.hpp>
#include <unistd.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <signal.h>
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#include <algorithm>
using json = nlohmann::json;

class GtpEngine {
    pid_t pid{-1};
    int toChild{-1}, fromChild{-1};
    std::mutex m;
    std::string readLine() {
        std::string s; char c;
        while (true) {
            ssize_t n = ::read(fromChild, &c, 1);
            if (n <= 0) throw std::runtime_error("KataGo process closed its output");
            if (c == '\n') break;
            if (c != '\r') s += c;
        }
        return s;
    }
public:
    ~GtpEngine(){ stop(); }
    void start(const std::string& bin, const std::string& model, const std::string& cfg) {
        int inPipe[2], outPipe[2];
        if (pipe(inPipe) || pipe(outPipe)) throw std::runtime_error("pipe() failed");
        pid = fork();
        if (pid < 0) throw std::runtime_error("fork() failed");
        if (pid == 0) {
            dup2(inPipe[0], STDIN_FILENO); dup2(outPipe[1], STDOUT_FILENO);
            close(inPipe[1]); close(outPipe[0]); close(inPipe[0]); close(outPipe[1]);
            if (cfg.empty()) execl(bin.c_str(), bin.c_str(), "gtp", "-model", model.c_str(), (char*)nullptr);
            else execl(bin.c_str(), bin.c_str(), "gtp", "-model", model.c_str(), "-config", cfg.c_str(), (char*)nullptr);
            _exit(127);
        }
        close(inPipe[0]); close(outPipe[1]);
        toChild = inPipe[1]; fromChild = outPipe[0];
    }
    void stop() {
        if (pid > 0) { try { command("quit"); } catch (...) {} close(toChild); close(fromChild); waitpid(pid, nullptr, 0); pid=-1; }
    }
    std::string command(const std::string& cmd) {
        std::lock_guard<std::mutex> lock(m);
        std::string line = cmd + "\n";
        if (::write(toChild, line.c_str(), line.size()) < 0) throw std::runtime_error("Cannot write to KataGo");
        std::string first = readLine();
        while (true) {
            std::string line2 = readLine();
            if (line2.empty()) break;
            first += "\n" + line2;
        }
        if (!first.empty() && first[0] == '?') throw std::runtime_error(first);
        return first;
    }
};

static GtpEngine engine;
static std::mutex gameMutex;
static int boardSize=19;
static std::string human="B", strength="normal";
static double komi=7.5;
static bool gameOver=false;
static int moveCount=0;

static std::string trim(std::string s) {
    auto a=s.find_first_not_of(" \t\r\n"); if(a==std::string::npos) return "";
    auto b=s.find_last_not_of(" \t\r\n"); return s.substr(a,b-a+1);
}
static std::string gtpMove(const std::string& raw) {
    std::string s=trim(raw);
    auto p=s.find('\n'); if(p!=std::string::npos) s=s.substr(0,p);
    auto space=s.find(' '); if(space!=std::string::npos) s=s.substr(space+1);
    return trim(s);
}
static std::string aiMove() {
    int visits = strength=="easy" ? 5 : (strength=="strong" ? 30 : 12);
    try {
        engine.command("kata-set-param maxVisits " + std::to_string(visits));
    } catch (...) {}
    return gtpMove(engine.command("genmove " + (human=="B" ? std::string("W") : std::string("B"))));
}
static json state(const std::string& message="") {
    return {{"ok",true},{"message",message},{"size",boardSize},{"human",human},{"strength",strength},{"gameOver",gameOver},{"moves",moveCount}};
}

int main() {
    const char* bin=std::getenv("KATAGO_BIN");
    const char* model=std::getenv("KATAGO_MODEL");
    const char* cfg=std::getenv("KATAGO_CONFIG");
    if(!bin || !model) { std::cerr<<"Set KATAGO_BIN and KATAGO_MODEL\n"; return 2; }
    try { engine.start(bin, model, cfg?cfg:""); }
    catch(const std::exception& e){ std::cerr<<e.what()<<"\n"; return 2; }

    httplib::Server svr;
    svr.set_mount_point("/", "./frontend");
    svr.Get("/api/health", [](const httplib::Request&, httplib::Response& res){
        res.set_content(R"({"ok":true,"engine":"KataGo"})","application/json");
    });

    svr.Post("/api/new", [](const httplib::Request& req, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            auto j=json::parse(req.body);
            int size=j.value("size",19); if(size!=9 && size!=13 && size!=19) throw std::runtime_error("棋盤大小必須是 9、13 或 19");
            std::string side=j.value("human",std::string("B"));
            if(side!="B" && side!="W") throw std::runtime_error("human 必須是 B 或 W");
            boardSize=size; human=side; komi=j.value("komi",7.5); strength=j.value("strength",std::string("normal"));
            if(strength!="easy" && strength!="normal" && strength!="strong") strength="normal";
            
            int handicap = j.value("handicap", 0);
            engine.command("boardsize "+std::to_string(boardSize));
            engine.command("clear_board");
            engine.command("komi "+std::to_string(komi));
            moveCount=0; gameOver=false;

            std::vector<std::string> hStones;
            if (handicap >= 2 && handicap <= 9) {
                std::string rawH = engine.command("fixed_handicap " + std::to_string(handicap));
                std::string cleanH = trim(rawH);
                if (!cleanH.empty() && cleanH[0] == '=') cleanH = trim(cleanH.substr(1));
                std::istringstream iss(cleanH);
                std::string hv;
                while (iss >> hv) hStones.push_back(hv);
            }

            std::string ai="";
            if (human == "W" || handicap >= 2) {
                if (!(handicap >= 2 && human == "W")) {
                    ai = aiMove();
                    ++moveCount;
                }
            }
            auto out=state("新棋局開始");
            out["aiMove"]=ai;
            out["handicapStones"]=hStones;
            res.set_content(out.dump(),"application/json");
        } catch(const std::exception& e){ res.status=400; res.set_content(json{{"ok",false},{"error",e.what()}}.dump(),"application/json"); }
    });

    svr.Post("/api/move", [](const httplib::Request& req, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            if(gameOver) throw std::runtime_error("本局已結束，請重新開始");
            auto j=json::parse(req.body); std::string v=j.at("vertex").get<std::string>();
            engine.command("play "+human+" "+v); ++moveCount;
            std::string ai=aiMove(); ++moveCount;
            auto out=state("落子完成"); out["aiMove"]=ai;
            res.set_content(out.dump(),"application/json");
        } catch(const std::exception& e){ res.status=400; res.set_content(json{{"ok",false},{"error",e.what()}}.dump(),"application/json"); }
    });

    svr.Post("/api/pass", [](const httplib::Request&, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            engine.command("play "+human+" pass"); ++moveCount;
            std::string ai=aiMove(); ++moveCount;
            auto out=state("已虛手"); out["aiMove"]=ai;
            res.set_content(out.dump(),"application/json");
        } catch(const std::exception& e){ res.status=400; res.set_content(json{{"ok",false},{"error",e.what()}}.dump(),"application/json"); }
    });

    svr.Post("/api/undo", [](const httplib::Request&, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            engine.command("undo");
            if(moveCount>0) --moveCount;
            if(moveCount>0){ engine.command("undo"); --moveCount; }
            gameOver=false;
            res.set_content(state("已悔棋").dump(),"application/json");
        } catch(const std::exception& e){ res.status=400; res.set_content(json{{"ok",false},{"error",e.what()}}.dump(),"application/json"); }
    });

    svr.Post("/api/score", [](const httplib::Request&, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            std::string raw = engine.command("final_score");
            std::string score = gtpMove(raw);
            std::string desc = score;
            if (score.size() >= 3 && (score[0] == 'B' || score[0] == 'W') && score[1] == '+') {
                std::string side = (score[0] == 'B') ? "黑棋" : "白棋";
                std::string diff = score.substr(2);
                if (diff == "R" || diff == "Resign") desc = side + "中盤勝";
                else desc = side + "勝 " + diff + " 目（子）";
            } else if (score == "0" || score == "Draw") {
                desc = "和棋";
            }
            json out = state("終局計算完成：" + desc);
            out["score"] = score;
            out["scoreText"] = desc;
            res.set_content(out.dump(), "application/json");
        } catch(const std::exception& e){
            res.status = 400;
            res.set_content(json{{"ok", false}, {"error", e.what()}}.dump(), "application/json");
        }
    });
 svr.Post("/api/analyze", [](const httplib::Request&, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            std::string raw = engine.command("kata-raw-nn 0");
            std::istringstream iss(raw);
            std::string line;
            double whiteWin = 0.5, whiteLead = 0.0;
            std::vector<double> ownership;
            bool readingOwnership = false;

            while (std::getline(iss, line)) {
                line = trim(line);
                if (line.empty()) continue;
                if (line.rfind("whiteWin", 0) == 0) {
                    std::istringstream ls(line);
                    std::string k; ls >> k >> whiteWin;
                } else if (line.rfind("whiteLead", 0) == 0) {
                    std::istringstream ls(line);
                    std::string k; ls >> k >> whiteLead;
                } else if (line.rfind("whiteOwnership", 0) == 0) {
                    readingOwnership = true;
                } else if (readingOwnership) {
                    if (std::isalpha(static_cast<unsigned char>(line[0]))) {
                        readingOwnership = false;
                    } else {
                        std::istringstream ls(line);
                        double val;
                        while (ls >> val) ownership.push_back(val);
                    }
                }
            }
svr.Post("/api/review_step", [](const httplib::Request& req, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            auto j = json::parse(req.body);
            int sz = j.value("size", boardSize);
            double km = j.value("komi", komi);
            auto hStones = j.value("handicapStones", std::vector<std::string>{});
            auto stepMoves = j.value("moves", std::vector<json>{});
            auto allMoves = j.value("allMoves", std::vector<json>{});

            // 1. 重建指定歷史步數的盤面
            engine.command("boardsize " + std::to_string(sz));
            engine.command("clear_board");
            engine.command("komi " + std::to_string(km));
            for (const auto& hs : hStones) {
                engine.command("play B " + hs);
            }
            for (const auto& m : stepMoves) {
                std::string c = m.value("color", "B");
                std::string v = m.value("vertex", "pass");
                engine.command("play " + c + " " + v);
            }

            // 2. 用 kata-raw-nn 0 取得該步的勝率、目數差與網路推薦選點 (policy)
            std::string raw = engine.command("kata-raw-nn 0");
            std::istringstream iss(raw);
            std::string line;
            double whiteWin = 0.5, whiteLead = 0.0;
            std::vector<double> policy;
            bool readingPolicy = false;

            while (std::getline(iss, line)) {
                line = trim(line);
                if (line.empty()) continue;
                if (line.rfind("whiteWin", 0) == 0) {
                    std::istringstream ls(line); std::string k; ls >> k >> whiteWin;
                } else if (line.rfind("whiteLead", 0) == 0) {
                    std::istringstream ls(line); std::string k; ls >> k >> whiteLead;
                } else if (line.rfind("policy", 0) == 0 && line.rfind("policyPass", 0) != 0) {
                    readingPolicy = true;
                } else if (readingPolicy) {
                    if (std::isalpha(static_cast<unsigned char>(line[0]))) {
                        readingPolicy = false;
                    } else {
                        std::istringstream ls(line);
                        std::string tok;
                        while (ls >> tok) {
                            if (tok == "NAN" || tok == "nan" || tok == "-nan") policy.push_back(-1.0);
                            else {
                                try { policy.push_back(std::stod(tok)); } catch (...) { policy.push_back(-1.0); }
                            }
                        }
                    }
                }
            }

            // 找出機率最高的前 3 個推薦選點
            std::vector<std::pair<double, int>> cands;
            for (int i = 0; i < (int)policy.size() && i < sz * sz; ++i) {
                if (policy[i] > 0.01) cands.push_back({policy[i], i});
            }
            std::sort(cands.rbegin(), cands.rend());

            const std::string letters = "ABCDEFGHJKLMNOPQRST";
            json topMoves = json::array();
            for (int i = 0; i < std::min(3, (int)cands.size()); ++i) {
                int idx = cands[i].second;
                int x = idx % sz;
                int y = idx / sz;
                std::string coord = std::string(1, letters[x]) + std::to_string(sz - y);
                topMoves.push_back({
                    {"vertex", coord},
                    {"prob", cands[i].first}
                });
            }

            // 3. 算完後立刻把 KataGo 恢復成原本完整對局進度，不影響繼續下棋
            engine.command("boardsize " + std::to_string(boardSize));
            engine.command("clear_board");
            engine.command("komi " + std::to_string(komi));
            for (const auto& hs : hStones) {
                engine.command("play B " + hs);
            }
            for (const auto& m : allMoves) {
                std::string c = m.value("color", "B");
                std::string v = m.value("vertex", "pass");
                engine.command("play " + c + " " + v);
            }

            json out = state("覆盤單步分析完成");
            out["blackWin"] = 1.0 - whiteWin;
            out["whiteWin"] = whiteWin;
            out["blackLead"] = -whiteLead;
            out["topMoves"] = topMoves;
            res.set_content(out.dump(), "application/json");
        } catch(const std::exception& e) {
            res.status = 400;
            res.set_content(json{{"ok", false}, {"error", e.what()}}.dump(), "application/json");
        }
    });
            json out = state("局勢分析完成");
            out["blackWin"] = 1.0 - whiteWin;
            out["whiteWin"] = whiteWin;
            out["blackLead"] = -whiteLead;
            out["ownership"] = ownership; // 正值代表白空，負值代表黑空
            res.set_content(out.dump(), "application/json");
        } catch(const std::exception& e) {
            res.status = 400;
            res.set_content(json{{"ok", false}, {"error", e.what()}}.dump(), "application/json");
        }
    });


   
    int port=8080; if(const char* p=std::getenv("PORT")) port=std::atoi(p);
    std::cout<<"Go server listening on 0.0.0.0:"<<port<<"\n";
    svr.listen("0.0.0.0",port);
}
