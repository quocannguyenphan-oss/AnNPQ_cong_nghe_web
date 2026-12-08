# Ex3 Fullstack RBAC

Ứng dụng mẫu dùng Express, MongoDB, Mongoose và React CDN. API có tiền tố `/api/v1`. Express cũng phục vụ thư mục `frontend` tại `http://localhost:3001/`.

## Chạy trên Windows

Cần Node.js 20.20.2 hoặc mới hơn và MongoDB. Có thể dùng MongoDB đã cài, một database Atlas riêng hoặc container cục bộ:

```powershell
docker run --rm -d --name rbac-mongo -p 127.0.0.1:27017:27017 mongo:8.0
cd backend
npm ci
Copy-Item .env.example .env
```

Điền `MONGODB_URI` (ví dụ `mongodb://127.0.0.1:27017/it4409_rbac`), `JWT_SECRET` và `SEED_PASSWORD` trong `.env`. Dùng chuỗi ngẫu nhiên dài cho JWT và mật khẩu riêng cho dữ liệu mẫu. Nếu dùng Atlas, điền URI của database dành riêng cho bài này.

```powershell
npm run seed
npm start
```

Mở `http://localhost:3001/`. Các thư viện giao diện được tải từ CDN. Nếu mở frontend bằng Live Server tại cổng 5500 thì backend cần cho phép origin tương ứng trong `CORS_ORIGINS`. Khi dùng backend của giảng viên, đổi `API_BASE` ở đầu `frontend/app.jsx`.

## Tài khoản mẫu

Mật khẩu ban đầu của các tài khoản là giá trị `SEED_PASSWORD`. Tên và email dưới đây là dữ liệu minh họa. Có thể sửa mảng `accounts` trong `backend/seed.js` nếu cần danh sách riêng cho lớp.

| Email | Vai trò |
| --- | --- |
| admin@example.test | super-admin |
| manager@example.test | user-manager |
| auditor@example.test | auditor |
| member@example.test | member |
| assistant@example.test | member, tro-giang |
| nguyen.member2@example.test | member |

Chạy seed nhiều lần trên cùng database không tạo bản ghi trùng. Seed chỉ đặt vai trò, họ tên và mật khẩu của tài khoản ở lần tạo đầu tiên. Dùng một database mới nếu muốn quay về trạng thái mẫu ban đầu.

## Kiểm thử

1. Import `postman/RBAC.postman_collection.json` vào Postman.
2. Đặt biến collection `seedPassword` theo `.env`. Điều chỉnh `baseUrl` và các email nếu đã đổi cấu hình.
3. Chạy toàn bộ collection theo thứ tự. Các request chuẩn bị lấy token và ID từ API. T06 và T15 tạo tài khoản riêng cho từng lượt chạy. Hai tài khoản kiểm thử được xóa mềm ở cuối các nhóm tương ứng.

Middleware lấy quyền hiện hành từ MongoDB ngay cả khi dùng lại token cũ. Các thao tác ghi cần kiểm tra ràng buộc chung được thực thi tuần tự trong một tiến trình API, phù hợp với cách chạy bản mẫu. Nếu triển khai nhiều tiến trình, cần chuyển các ràng buộc liên tài liệu sang cơ chế đồng bộ ở cấp database.

Không đưa `.env` hoặc `node_modules` vào bài nộp.

Ảnh giao diện đã chụp nằm trong `screenshots/` gồm `super-admin.png`, `user-manager.png` và `member.png`.
