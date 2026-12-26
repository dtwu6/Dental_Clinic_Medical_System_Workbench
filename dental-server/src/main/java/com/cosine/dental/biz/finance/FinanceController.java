package com.cosine.dental.biz.finance;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 经营账房接口（管理员） */
@RestController
@RequestMapping("/api/admin/finance")
public class FinanceController {

    private final BasicService basic;
    private final StockService stock;
    private final BillService bills;

    public FinanceController(BasicService basic, StockService stock, BillService bills) {
        this.basic = basic;
        this.stock = stock;
        this.bills = bills;
    }

    /* ---------- 基础数据 ---------- */

    @GetMapping("/patients")
    public ApiResponse<List<Map<String, Object>>> patients(@RequestParam(required = false) String keyword) {
        return ApiResponse.ok(basic.patients(keyword));
    }

    @GetMapping("/categories")
    public ApiResponse<List<Map<String, Object>>> categories(@RequestParam(required = false) String type) {
        return ApiResponse.ok(basic.categories(type));
    }

    @PostMapping("/categories")
    public ApiResponse<Map<String, Object>> saveCategory(@RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(basic.saveCategory(body == null ? Map.of() : body));
    }

    @DeleteMapping("/categories/{id}")
    public ApiResponse<Map<String, Object>> deleteCategory(@PathVariable Long id) {
        return ApiResponse.ok(basic.deleteCategory(id));
    }

    @GetMapping("/items")
    public ApiResponse<List<Map<String, Object>>> items(@RequestParam(required = false) String keyword) {
        return ApiResponse.ok(basic.items(keyword));
    }

    @PostMapping("/items")
    public ApiResponse<Map<String, Object>> saveItem(@RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(basic.saveItem(body == null ? Map.of() : body));
    }

    @DeleteMapping("/items/{id}")
    public ApiResponse<Boolean> deleteItem(@PathVariable Long id) {
        return ApiResponse.ok(basic.deleteItem(id));
    }

    /* ---------- 耗材 ---------- */

    @GetMapping("/consumable-categories")
    public ApiResponse<List<Map<String, Object>>> consumableCategories() {
        return ApiResponse.ok(basic.consumableCategories());
    }

    @PostMapping("/consumable-categories")
    public ApiResponse<Map<String, Object>> saveConsumableCategory(
            @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(basic.saveConsumableCategory(body == null ? Map.of() : body));
    }

    @DeleteMapping("/consumable-categories/{name}")
    public ApiResponse<Boolean> deleteConsumableCategory(@PathVariable String name) {
        return ApiResponse.ok(basic.deleteConsumableCategory(name));
    }

    @GetMapping("/consumables")
    public ApiResponse<Map<String, Object>> consumables(@RequestParam(required = false) String keyword,
                                                        @RequestParam(required = false) String category) {
        return ApiResponse.ok(stock.consumables(keyword, category));
    }

    @PostMapping("/consumables")
    public ApiResponse<Map<String, Object>> saveConsumable(@RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(stock.saveConsumable(body == null ? Map.of() : body));
    }

    @DeleteMapping("/consumables/{id}")
    public ApiResponse<Boolean> deleteConsumable(@PathVariable Long id) {
        return ApiResponse.ok(stock.deleteConsumable(id));
    }

    /* ---------- BOM ---------- */

    @GetMapping("/boms")
    public ApiResponse<List<Map<String, Object>>> boms() {
        return ApiResponse.ok(stock.boms());
    }

    @PostMapping("/boms")
    public ApiResponse<Map<String, Object>> saveBom(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        List<Map<String, Object>> lines = new ArrayList<>();
        if (b.get("lines") instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> line = (Map<String, Object>) m;
                    lines.add(line);
                }
            }
        }
        return ApiResponse.ok(stock.saveBom(FinanceSupport.longOf(b.get("itemId")), lines));
    }

    /* ---------- 流水 ---------- */

    @GetMapping("/bills")
    public ApiResponse<Map<String, Object>> bills(@RequestParam(required = false) String month,
                                                  @RequestParam(required = false) String type,
                                                  @RequestParam(defaultValue = "0") long categoryId,
                                                  @RequestParam(required = false) String paymentMethod,
                                                  @RequestParam(required = false) String keyword,
                                                  @RequestParam(defaultValue = "1") int page,
                                                  @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(bills.bills(month, type, categoryId, paymentMethod, keyword, page, size));
    }

    @PostMapping("/bills")
    public ApiResponse<Map<String, Object>> createBill(@RequestAttribute("userId") Long userId,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(bills.create(userId, body == null ? Map.of() : body));
    }

    @PostMapping("/bills/{id}/void")
    public ApiResponse<Boolean> voidBill(@RequestAttribute("userId") Long userId,
                                         @PathVariable Long id,
                                         @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(bills.voidBill(userId, id, FinanceSupport.str(b.get("reason"))));
    }

    /* ---------- 月结 ---------- */

    @GetMapping("/locks")
    public ApiResponse<List<Map<String, Object>>> locks() {
        return ApiResponse.ok(bills.locks());
    }

    @PostMapping("/locks/{month}")
    public ApiResponse<Map<String, Object>> lock(@RequestAttribute("userId") Long userId,
                                                 @PathVariable String month) {
        return ApiResponse.ok(bills.lockMonth(userId, month));
    }

    @DeleteMapping("/locks/{month}")
    public ApiResponse<Boolean> unlock(@RequestAttribute("userId") Long userId,
                                       @PathVariable String month,
                                       @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(bills.unlockMonth(userId, month, FinanceSupport.str(b.get("reason"))));
    }

    /* ---------- 汇总 / 趋势 / 固定支出 ---------- */

    @GetMapping("/summary")
    public ApiResponse<Map<String, Object>> summary(@RequestParam(required = false) String month) {
        return ApiResponse.ok(bills.summary(month));
    }

    @GetMapping("/trend")
    public ApiResponse<List<Map<String, Object>>> trend(@RequestParam(defaultValue = "6") int months) {
        return ApiResponse.ok(bills.trend(months));
    }

    @PostMapping("/recurring/generate")
    public ApiResponse<Map<String, Object>> generateRecurring(@RequestAttribute("userId") Long userId,
                                                              @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(bills.generateRecurring(userId, FinanceSupport.str(b.get("month"))));
    }
}
