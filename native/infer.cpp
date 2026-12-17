// One local job per process. Prompt and output only travel through anonymous pipes.
#include "llama.h"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <iterator>
#include <string>
#include <vector>

int main(int argc, char **argv) {
    if (argc != 4) return 1;
    const bool embed = std::string(argv[1]) == "embed";
    const std::string input(std::istreambuf_iterator<char>(std::cin), {});
    if (input.empty() || input.size() > 32000) return 2;
    llama_backend_init();
    auto mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    auto *model = llama_model_load_from_file(argv[2], mp);
    if (!model) return 3;
    auto *vocab = llama_model_get_vocab(model);
    std::vector<llama_token> tokens(input.size() * 2 + 16);
    int count = llama_tokenize(vocab, input.data(), input.size(), tokens.data(), tokens.size(), true, !embed);
    if (count <= 0 || (!embed && count > 3800)) return 4;
    if (embed && count > 256) {
        tokens[255] = tokens[count - 1];
        count = 256;
    }
    auto cp = llama_context_default_params();
    cp.n_threads = cp.n_threads_batch = std::clamp(atoi(argv[3]), 1, 4);
    cp.n_ctx = embed ? 512 : 4096;
    cp.n_batch = cp.n_ubatch = 512;
    cp.embeddings = embed;
    if (embed) cp.pooling_type = LLAMA_POOLING_TYPE_MEAN;
    auto *ctx = llama_init_from_model(model, cp);
    if (!ctx) return 5;
    auto *batch = llama_batch_ext_init(ctx);
    int pos = 0;
    auto run = [&](const llama_token *ids, int n, bool last) {
        llama_batch_ext_clear(batch);
        for (int i = 0; i < n; i++, pos++) {
            auto idx = llama_batch_ext_add_token(batch, 0, ids[i]);
            if (idx < 0) return false;
            llama_batch_ext_set_pos(batch, idx, &pos);
            if (embed) llama_batch_ext_set_output_embd(batch, idx, true);
            else llama_batch_ext_set_output_logits(batch, idx, last && i == n - 1);
        }
        return llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, batch) == 0;
    };
    while (pos < count) {
        int n = std::min(512, count - pos);
        if (!run(tokens.data() + pos, n, pos + n == count)) return 6;
    }
    if (embed) {
        const float *vec = llama_get_embeddings_seq(ctx, 0);
        if (!vec || llama_model_n_embd(model) != 384) return 7;
        double norm = 0;
        for (int i = 0; i < 384; ++i) norm += vec[i] * vec[i];
        if (!std::isfinite(norm) || norm <= 0) return 8;
        std::cout << "[";
        for (int i = 0; i < 384; ++i) std::cout << (i ? "," : "") << vec[i] / std::sqrt(norm);
        std::cout << "]";
    } else {
        auto *sampler = llama_sampler_init_greedy();
        for (int i = 0; i < 180; i++) {
            auto id = llama_sampler_sample(sampler, ctx, -1);
            if (llama_vocab_is_eog(vocab, id)) break;
            char piece[512];
            int n = llama_token_to_piece(vocab, id, piece, sizeof(piece), 0, false);
            if (n < 0) return 9;
            std::cout.write(piece, n);
            if (!run(&id, 1, true)) return 10;
        }
        llama_sampler_free(sampler);
    }
    llama_batch_ext_free(batch);
    llama_free(ctx);
    llama_model_free(model);
    llama_backend_free();
    return 0;
}
