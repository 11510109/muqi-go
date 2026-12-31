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
static std::vector<std::string> getStones(const std::string& color) {
    std::vector<std::string> stones;
    try {
        std::string raw = engine.command("list_stones " + color);
        std::string s = trim(raw);
        if (!s.empty() && s[0] == '=') s = trim(s.substr(1));
        std::istringstream iss(s);
        std::string v;
        while (iss >> v) {
            if (v != "None" && v != "none") stones.push_back(v);
        }
    } catch (...) {}
    return stones;
}
static std::string aiMove() {
    // 針對 Render 免費版 0.1 CPU 調整：大幅降低 visits 避免 HTTP 連線逾時
    int visits = strength=="easy" ? 5 : (strength=="strong" ? 30 : 12);
    try {
        engine.command("kata-set-param maxVisits " + std::to_string(visits));
    } catch (...) {
        // 若引擎不支援動態修改參數則忽略，改由 gtp.cfg 預設值控制
    }
    return gtpMove(engine.command("genmove " + (human=="B" ? std::string("W") : std::string("B"))));
}
static json state(const std::string& message="") {
    return {
        {"ok", true},
        {"message", message},
        {"size", boardSize},
        {"human", human},
        {"strength", strength},
        {"gameOver", gameOver},
        {"moves", moveCount},
        {"blackStones", getStones("B")},
        {"whiteStones", getStones("W")}
    };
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

            // 若有設定讓子（2~9子），在對應星位擺上黑子，並由白棋先下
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
            // 若玩家執白，或有讓子（讓子局固定白先），則由 AI 先下第一手
            if (human == "W" || handicap >= 2) {
                if (handicap >= 2 && human == "W") {
                    // 玩家執白被讓子時，第一手輪到玩家下，AI 不需先下
                } else {
                    ai = aiMove();
                    ++moveCount;
                }
            }
          
            out["aiMove"]=ai;
            out["handicapStones"]=hStones;
            auto out=state("新棋局開始"); out["aiMove"]=ai;
            res.set_content(out.dump(),"application/json");
        } catch(const std::exception& e){ res.status=400; res.set_content(json{{"ok",false},{"error",e.what()}}.dump(),"application/json"); }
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
     // 新增：終局數子（呼叫 KataGo 計算目前盤面勝負）
    svr.Post("/api/score", [](const httplib::Request&, httplib::Response& res){
        std::lock_guard<std::mutex> lock(gameMutex);
        try {
            // 執行 KataGo 終局計算
            std::string raw = engine.command("final_score");
            std::string score = gtpMove(raw); // 例如回傳 "B+2.5" 或 "W+1.5"
            
            // 將英文結果轉為好懂的中文說明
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
    int port=8080; if(const char* p=std::getenv("PORT")) port=std::atoi(p);
    std::cout<<"Go server listening on 0.0.0.0:"<<port<<"\n";
    svr.listen("0.0.0.0",port);
}
